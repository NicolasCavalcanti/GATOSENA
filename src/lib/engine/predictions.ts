import { randomUUID } from 'node:crypto';
import { sha256 } from '../crypto';
import { db, type Queryable } from '../db';
import { snapshotBefore } from '../draws';
import { matchDistribution } from '../history';
import { COUNTS, normalizeNumbers } from '../numbers';
import { audit } from '../settings';
import type { OfficialResult } from '../source/types';
import { isIsoDate, spDate } from '../time';

export const METHODS = ['selecao', 'uniform', 'ridge', 'ensemble', 'consensus'] as const;
export type Method = (typeof METHODS)[number];
export const METHOD_NAMES: Record<Method, string> = {
  selecao: 'Seleção do site', uniform: 'Seleção aleatória de referência', ridge: 'Ridge', ensemble: 'Ensemble', consensus: 'Consenso Ridge + ensemble',
};
interface Combo { method: Method; ticketSize: number; candidateSize: number }
const FEW = 40;

/** Mesmo formato do histórico entregue com o motor, para que os hashes sejam comparáveis. */
export const historyCsv = (r: OfficialResult[]) =>
  `${['contest,date,n1,n2,n3,n4,n5,n6', ...r.map((x) => [x.number, x.date, ...x.numbers].join(','))].join('\r\n')}\r\n`;

async function combos(q: Queryable, snapshotId: string): Promise<Combo[]> {
  // Um consenso inviável não é tentado de novo com o mesmo histórico.
  const extra = await q.query('select ticket_size, candidate_size from gs.consensus_combos where error_snapshot is distinct from $1 order by 1, 2', [snapshotId]);
  return [
    ...METHODS.flatMap((method) => COUNTS.map((n) => ({ method, ticketSize: n, candidateSize: n }))),
    ...extra.map((e) => ({ method: 'consensus' as const, ticketSize: e.ticket_size as number, candidateSize: e.candidate_size as number })),
  ];
}

/** Próximo concurso aberto e consecutivo ao último resultado. */
async function target(q: Queryable) {
  const [t] = await q.query<{ number: number; date: string }>(
    `select number, date from gs.draws where status = 'upcoming' and source <> 'demo'
       and coalesce(scheduled_at, date::timestamp at time zone 'America/Sao_Paulo') > now()
       and number = 1 + (select max(number) from gs.draws where status = 'drawn' and source <> 'demo')`);
  return t ?? null;
}

/** O que o processo do motor precisa calcular e conferir agora. */
export async function engineTask() {
  const d = await db();
  const toScore = await d.query(
    `select p.id, p.numbers, r.numbers actual from gs.predictions p join gs.draws r on r.number = p.draw_number and r.date = p.draw_date and r.status = 'drawn'
     where not exists (select 1 from gs.prediction_scores s where s.prediction_id = p.id) order by p.draw_number limit 500`);
  const draw = await target(d);
  if (!draw) return { draw: null, toScore };
  const data = await snapshotBefore(d, draw.number);
  if (data.results.some((r, i) => r.number !== i + 1)) return { draw: null, toScore, problem: 'O histórico precisa ter todos os concursos desde o 1.' };
  const csv = historyCsv(data.results);
  const done = await d.query(
    `select method, ticket_size "ticketSize", candidate_size "candidateSize", package_sha256 "packageSha256" from gs.predictions where draw_number = $1 and draw_date = $2 and snapshot_id = $3`,
    [draw.number, draw.date, data.id]);
  return { draw, snapshotId: data.id, historySha256: sha256(csv), csv, combos: await combos(d, data.id), done, toScore };
}

const HEX = /^[0-9a-f]{64}$/;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Confere e registra um lote de previsões. Tudo é recusado se um item não bater. */
export async function recordPredictions(body: any) {
  const { draw, snapshotId, packageSha256, modelSha256 = null, runtime } = body ?? {};
  if (!HEX.test(packageSha256) || (modelSha256 !== null && !HEX.test(modelSha256)) || !runtime || !Array.isArray(body.items) || !body.items.length || body.items.length > FEW) throw new Error('lote inválido');
  return (await db()).tx(async (q) => {
    const now = await target(q);
    if (!now || now.number !== draw?.number || now.date !== draw?.date) throw new Error('o concurso mudou ou já foi encerrado');
    const data = await snapshotBefore(q, now.number);
    if (data.id !== snapshotId) throw new Error('o histórico mudou durante o cálculo');
    const historySha = sha256(historyCsv(data.results));
    let saved = 0, repeated = 0;
    for (const { text, sha256: digest } of body.items) {
      if (typeof text !== 'string' || sha256(text) !== digest) throw new Error('hash da resposta não confere');
      const r = JSON.parse(text), req = r.request, m = r.metadata, numbers = normalizeNumbers(r.selected_numbers, req?.ticket_size);
      if (!numbers || !same(numbers, r.selected_numbers)) throw new Error('dezenas inválidas');
      if (req.contest !== now.number || req.draw_date !== now.date || req.mode !== 'snapshot' || !METHODS.includes(req.method)) throw new Error('previsão de outro concurso ou modo');
      if (m.history_last_contest !== data.lastDraw || m.history_csv_sha256 !== historySha) throw new Error('previsão calculada com outro histórico');
      if ((req.method === 'ensemble') !== (typeof r.model_joint_probability === 'number')) throw new Error('probabilidade conjunta incoerente com o método');
      if (req.method === 'selecao') {
        // O histórico que decidiu a escolha precisa ser o mesmo que o site mostra abaixo das dezenas.
        const [,,,, four, five, six] = matchDistribution(numbers, data.results), h = r.decision?.past_hits;
        if (r.decision?.past_draws !== data.results.length || h?.six !== six || h?.five !== five || h?.four !== four) throw new Error('acertos históricos não conferem com os resultados oficiais');
      }
      const needsModel = req.method === 'ensemble' || req.method === 'consensus' || req.method === 'selecao';
      const [row] = await q.query(
        `insert into gs.predictions (id, draw_number, draw_date, method, mode, ticket_size, candidate_size, engine_version, snapshot_id, history_sha256, package_sha256, model_sha256, numbers, response, response_sha256, runtime)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) on conflict do nothing returning id`,
        [randomUUID(), now.number, now.date, req.method, req.mode, req.ticket_size, req.candidate_size, r.engine_version, snapshotId, historySha, packageSha256, needsModel ? modelSha256 : null, numbers, text, digest, JSON.stringify(runtime)]);
      if (row) { saved++; continue; }
      repeated++;
      const [old] = await q.query(
        `select numbers from gs.predictions where draw_number = $1 and draw_date = $2 and method = $3 and ticket_size = $4 and candidate_size = $5 and engine_version = $6 and package_sha256 = $7 and snapshot_id = $8`,
        [now.number, now.date, req.method, req.ticket_size, req.candidate_size, r.engine_version, packageSha256, snapshotId]);
      if (!same(old?.numbers, numbers)) await audit(q, 'motor', 'previsao_divergente', { target: String(now.number), detail: { method: req.method, tamanho: req.ticket_size, candidatos: req.candidate_size } });
    }
    return { saved, repeated };
  });
}

/** Grava os acertos calculados pelo motor, depois de conferi-los com o resultado oficial. */
export async function recordScores(items: any) {
  if (!Array.isArray(items) || items.length > 500) throw new Error('lote inválido');
  return (await db()).tx(async (q) => {
    let saved = 0;
    for (const s of items) {
      const [p] = await q.query(`select p.numbers, r.numbers actual from gs.predictions p join gs.draws r on r.number = p.draw_number and r.date = p.draw_date and r.status = 'drawn' where p.id = $1`, [s?.id]);
      if (!p || !same(p.actual, s.score?.actual_numbers) || p.numbers.filter((n: number) => p.actual.includes(n)).length !== s.score.hits) throw new Error('acertos não conferem com o resultado oficial');
      saved += (await q.query('insert into gs.prediction_scores (prediction_id, actual, hits, prize_counts) values ($1,$2,$3,$4) on conflict do nothing returning 1', [s.id, p.actual, s.score.hits, JSON.stringify(s.score.prize_counts)])).length;
    }
    return { saved };
  });
}

/** Relato de uma rodada: falhas por combinação ficam visíveis na administração. */
export async function recordRun(run: any) {
  const d = await db();
  await d.query('insert into gs.engine_runs (draw_number, ok, detail) values ($1,$2,$3)', [run.draw, run.ok === true, JSON.stringify(run.detail ?? {})]);
  if (!run.ok) return;
  await d.query('update gs.consensus_combos set error = null, error_snapshot = null where error_snapshot is distinct from $1', [run.snapshotId]);
  for (const f of run.detail?.failures ?? []) {
    if (f.method === 'consensus') await d.query('update gs.consensus_combos set error = $3, error_snapshot = $4 where ticket_size = $1 and candidate_size = $2', [f.ticketSize, f.candidateSize, String(f.error).slice(0, 200), run.snapshotId]);
  }
}

/** Carga inicial do histórico. Só funciona enquanto não há resultado gravado. */
export async function bootstrapResults(list: any) {
  if (!Array.isArray(list) || !list.length) throw new Error('lista vazia');
  const rows = list.map((r: any, i) => {
    const numbers = normalizeNumbers(r?.numbers, 6);
    if (r?.number !== i + 1 || !isIsoDate(r?.date) || r.date > spDate() || !numbers) throw new Error(`resultado inválido na posição ${i + 1}`);
    return { n: r.number, d: r.date, s: numbers };
  });
  return (await db()).tx(async (q) => {
    await q.query('lock table gs.draws in share row exclusive mode');
    if ((await q.query(`select 1 from gs.draws where status = 'drawn' limit 1`)).length) throw new Error('o banco já tem resultados');
    await q.query(
      `insert into gs.draws (number, date, status, numbers, source, confirmed_at)
       select (r->>'n')::int, (r->>'d')::date, 'drawn', array(select jsonb_array_elements_text(r->'s')::int), 'admin', now() from jsonb_array_elements($1::jsonb) r`, [JSON.stringify(rows)]);
    await audit(q, 'motor', 'resultados_importados', { reason: 'histórico entregue com o motor, com conferência oficial parcial', detail: { quantidade: rows.length } });
    return { saved: rows.length };
  });
}

export async function findPrediction(q: Queryable, a: { draw: { number: number; date: string }; method: string; ticketSize: number; candidateSize: number; snapshotId: string }) {
  const [p] = await q.query(
    `select id, numbers from gs.predictions where draw_number = $1 and draw_date = $2 and method = $3 and ticket_size = $4 and candidate_size = $5 and snapshot_id = $6 order by created_at limit 1`,
    [a.draw.number, a.draw.date, a.method, a.ticketSize, a.candidateSize, a.snapshotId]);
  return p as { id: string; numbers: number[] } | undefined;
}
