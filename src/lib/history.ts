import { randomUUID } from 'node:crypto';
import { db, type Queryable } from './db';
import { normalizeNumbers } from './numbers';
import { audit } from './settings';
import { isIsoDate } from './time';

export const UNAVAILABLE = 'Histórico ainda indisponível para esta quantidade de dezenas.';
export const NOTICES = {
  pre_draw: 'Avaliação histórica com dados disponíveis antes de cada sorteio. Resultados passados não garantem acertos futuros.',
  retrospective: 'Estudo retrospectivo. Os resultados não equivalem a uma previsão realizada antes dos sorteios.',
  exploratory: 'Estudo exploratório com dados históricos, sem validação independente de previsão.',
} as const;
export type EvaluationType = keyof typeof NOTICES;

export async function publishedHistoryId(q: Queryable, configId: string, count: number): Promise<string | null> {
  const [h] = await q.query('select id from gs.history_snapshots where published and engine_config_id = $1 and number_count = $2', [configId, count]);
  return h?.id ?? null;
}
/**
 * Resumo do estudo e contagem por dezena. As duas saem dos mesmos jogos: para cada dezena exibida, em quantos deles
 * ela estava entre os acertos quando o jogo indicado teve exatamente 4, 5 ou 6 coincidências.
 */
export async function historyView(id: string | null, numbers: number[]) {
  const [h] = id ? await (await db()).query('select * from gs.history_snapshots where id = $1', [id]) : [];
  if (!h) return { status: 'unavailable' as const, notice: UNAVAILABLE };
  const games = await (await db()).query<{ number: number; date: string; matches: number; hit: number[] }>(
    `select draw_number number, draw_date date, matches, array(select unnest(selection) intersect select unnest(official) order by 1) hit from gs.history_draws where history_id = $1 and matches >= 4 order by draw_number`, [id]);
  const times = (n: number, m: number) => games.filter((g) => g.matches === m && g.hit.includes(n)).length;
  return {
    status: 'available' as const, numberCount: h.number_count as number, unit: 'draws' as const, sampleSize: h.sample_size as number,
    periodStart: h.period_start as string, periodEnd: h.period_end as string, updatedAt: (h.created_at as Date).toISOString(),
    evaluationType: h.evaluation_type as EvaluationType,
    exactMatches: { four: h.matches[4] as number, five: h.matches[5] as number, six: h.matches[6] as number },
    numbers: numbers.map((n) => ({ number: n, four: times(n, 4), five: times(n, 5), six: times(n, 6) })),
    bestDraws: games.filter((g) => g.matches >= 5).map((g) => ({ number: g.number, date: g.date, hits: g.hit })),
    notice: NOTICES[h.evaluation_type as EvaluationType],
  };
}

export interface HistoryImport {
  engineVersion: string; numberCount: number; protocol: string; evaluationType: EvaluationType;
  draws: { number: number; selection: number[]; dataCutoff?: string }[];
}
/** Importa a base detalhada. As coincidências são sempre recalculadas contra os resultados oficiais gravados. */
export async function importHistory(q: Queryable, input: HistoryImport, actor: string): Promise<string> {
  const { engineVersion, numberCount, protocol, evaluationType, draws } = input ?? {};
  if (!(evaluationType in NOTICES)) throw new Error('tipo de avaliação inválido');
  if (!protocol || typeof protocol !== 'string') throw new Error('informe o protocolo de avaliação');
  if (!Number.isInteger(numberCount) || numberCount < 6 || numberCount > 20) throw new Error('quantidade de dezenas inválida');
  if (!Array.isArray(draws) || !draws.length) throw new Error('amostra vazia');
  if (new Set(draws.map((d) => d.number)).size !== draws.length) throw new Error('há mais de uma seleção para o mesmo concurso');
  const [cfg] = await q.query(`select id from gs.engine_configs where version = $1 and adapter <> 'test-double'`, [engineVersion]);
  if (!cfg) throw new Error('versão do motor não cadastrada');
  const official = new Map((await q.query(`select number, date, numbers from gs.draws where status = 'drawn' and source <> 'demo' and number = any($1)`, [draws.map((d) => d.number)])).map((r) => [r.number, r]));
  const counts = [0, 0, 0, 0, 0, 0, 0];
  const rows = draws.map((d) => {
    const o = official.get(d.number);
    if (!o) throw new Error(`concurso ${d.number} sem resultado oficial gravado`);
    const sel = normalizeNumbers(d.selection, numberCount);
    if (!sel) throw new Error(`seleção inválida no concurso ${d.number}`);
    if (d.dataCutoff !== undefined && !isIsoDate(d.dataCutoff)) throw new Error(`corte inválido no concurso ${d.number}`);
    if (evaluationType === 'pre_draw' && !(d.dataCutoff && d.dataCutoff < o.date)) throw new Error(`concurso ${d.number} não comprova corte anterior ao sorteio`);
    const matches = sel.filter((n) => o.numbers.includes(n)).length;
    counts[matches]!++;
    return { n: d.number, date: o.date as string, sel, off: o.numbers as number[], matches, cut: d.dataCutoff ?? null };
  });
  const dates = rows.map((r) => r.date).sort();
  const id = randomUUID();
  await q.query(
    `insert into gs.history_snapshots (id, engine_config_id, number_count, protocol, evaluation_type, period_start, period_end, sample_size, matches)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [id, cfg.id, numberCount, protocol, evaluationType, dates[0], dates.at(-1), rows.length, counts]);
  await q.query(
    `insert into gs.history_draws (history_id, draw_number, draw_date, selection, official, matches, data_cutoff)
     select $1, (r->>'n')::int, (r->>'date')::date, array(select jsonb_array_elements_text(r->'sel')::int), array(select jsonb_array_elements_text(r->'off')::int), (r->>'matches')::int, (r->>'cut')::date
     from jsonb_array_elements($2::jsonb) r`, [id, JSON.stringify(rows)]);
  await audit(q, actor, 'historico_importado', { target: id, detail: { engineVersion, numberCount, evaluationType, amostra: rows.length, faixas: counts } });
  return id;
}
export async function publishHistory(q: Queryable, id: string, actor: string) {
  const [h] = await q.query('select * from gs.history_snapshots where id = $1 for update', [id]);
  if (!h) throw new Error('histórico não encontrado');
  await q.query('update gs.history_snapshots set published = false where published and engine_config_id = $1 and number_count = $2', [h.engine_config_id, h.number_count]);
  await q.query('update gs.history_snapshots set published = true where id = $1', [id]);
  await audit(q, actor, 'historico_publicado', { target: id });
}
