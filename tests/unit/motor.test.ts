import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { beforeEach, expect, test, vi } from 'vitest';
import { GET, POST } from '../../src/pages/api/internal/motor';
import { sha256 } from '../../src/lib/crypto';
import type { Db } from '../../src/lib/db';
import { snapshotBefore } from '../../src/lib/draws';
import { engineAdapter } from '../../src/lib/engine';
import { historyCsv } from '../../src/lib/engine/predictions';
import { parseCaixa } from '../../src/lib/source/caixa';
import { addDays, spDate } from '../../src/lib/time';
import { freshDb, hit } from './helpers';

const PACK = 'motor/pacote', TOKEN = 'credencial-de-teste', headers = { authorization: `Bearer ${TOKEN}` };
const csv = readFileSync(`${PACK}/assets/data/history.csv`, 'utf8');
const list = csv.trim().split('\r\n').slice(1).map((l) => { const [n, date, ...x] = l.split(','); return { number: Number(n), date: date!, numbers: x.map(Number) }; });
const day = addDays(spDate(), 2);
let d: Db;
const send = (body: unknown) => hit(POST, { method: 'POST', headers, body });
/** Resposta com o formato do motor; as dezenas são de teste. */
const answer = (o: { method?: string; size?: number; date?: string; last?: number; joint?: number | null; hash?: string; first?: number; decision?: object } = {}) => {
  const size = o.size ?? 6, method = o.method ?? 'ridge';
  const text = JSON.stringify({
    engine_version: '1.0.0', request: { contest: 3100, draw_date: o.date ?? day, method, mode: 'snapshot', ticket_size: size, candidate_size: size },
    selected_numbers: Array.from({ length: size }, (_, i) => i + (o.first ?? 1)), model_joint_probability: o.joint ?? null,
    metadata: { history_last_contest: o.last ?? 3099, history_csv_sha256: o.hash ?? sha256(csv) },
    ...(o.decision ? { decision: o.decision } : {}),
  });
  return { text, sha256: sha256(text) };
};
const batch = async (items: unknown[], extra: object = {}) => {
  const t = (await hit(GET, { headers })).json;
  return send({ kind: 'predictions', draw: t.draw, snapshotId: t.snapshotId, packageSha256: 'a'.repeat(64), modelSha256: 'b'.repeat(64), runtime: {}, items, ...extra });
};

beforeEach(async () => {
  vi.stubEnv('MOTOR_TOKEN', TOKEN);
  d = await freshDb();
  expect((await send({ kind: 'bootstrap', results: list })).json).toEqual({ saved: 3099 });
  await d.query(`insert into gs.draws (number, date, status, source, confirmed_at) values (3100, $1, 'upcoming', 'admin', now())`, [day]);
});

test('sem credencial, o canal não existe', async () => {
  expect((await hit(GET)).status).toBe(404);
  expect((await hit(POST, { method: 'POST', headers: { authorization: 'Bearer outra' }, body: {} })).status).toBe(404);
});
test('credencial temporária gravada no banco vale até expirar', async () => {
  const get = async () => (await hit(GET, { headers: { authorization: 'Bearer temporaria' } })).status;
  const save = (at: string) => d.query(`insert into gs.settings (key, value) values ('motor_token', $1) on conflict (key) do update set value = excluded.value`, [JSON.stringify({ sha256: sha256('temporaria'), expiresAt: at })]);
  expect(await get()).toBe(404); await save(new Date(Date.now() + 60_000).toISOString()); expect(await get()).toBe(200); expect((await hit(GET)).status).toBe(404);
  await save(new Date(Date.now() - 1000).toISOString()); expect(await get()).toBe(404);
});
test('entrega o histórico idêntico ao do pacote e todas as combinações', async () => {
  const { json: t } = await hit(GET, { headers });
  expect(t.csv).toBe(csv); expect(t.historySha256).toBe(sha256(csv)); expect(t.draw).toEqual({ number: 3100, date: day });
  expect(t.combos).toHaveLength(76); expect(t.combos.at(-1)).toEqual({ method: 'consensus', ticketSize: 7, candidateSize: 9 });
  expect((await send({ kind: 'bootstrap', results: list })).status).toBe(422);
});
test('registra uma vez, não altera depois e serve a previsão pelo adaptador', async () => {
  expect((await batch([answer(), answer({ method: 'ensemble', joint: 0.001 })])).json).toEqual({ saved: 2, repeated: 0 });
  expect((await batch([answer({ first: 2 })])).json).toEqual({ saved: 0, repeated: 1 });
  expect(await d.query(`select 1 from gs.audit_events where action = 'previsao_divergente'`)).toHaveLength(1);
  await expect(d.query('update gs.predictions set numbers = numbers')).rejects.toThrow('imutável');
  await expect(d.query('delete from gs.predictions')).rejects.toThrow('imutável');
  const data = await snapshotBefore(d, 3100);
  const input = (n: number) => ({ draw: { number: 3100, date: day }, numberCount: n, data: { snapshotId: data.id, lastDraw: 3099, results: [] }, version: 'x', params: { method: 'ridge' } });
  const got = await engineAdapter('registro')!.generate(input(6), AbortSignal.timeout(1000));
  expect(got.numbers).toEqual([1, 2, 3, 4, 5, 6]); expect(got.predictionId).toBeTruthy();
  await expect(engineAdapter('registro')!.generate(input(7), AbortSignal.timeout(1000))).rejects.toThrow('ainda não calculada');
});
test('recusa hash, histórico, data ou probabilidade incoerentes', async () => {
  for (const bad of [{ ...answer(), sha256: 'c'.repeat(64) }, answer({ last: 3098 }), answer({ hash: 'd'.repeat(64) }), answer({ date: addDays(day, 1) }), answer({ joint: 0.1 }), answer({ method: 'ensemble' })]) {
    expect((await batch([answer({ size: 8 }), bad])).status).toBe(422);
  }
  expect(await d.query('select 1 from gs.predictions')).toHaveLength(0);
});
test('a seleção do site só entra com o histórico igual ao dos resultados oficiais', async () => {
  const mine = [1, 2, 3, 4, 5, 6, 7], at = (n: number) => list.filter((x) => x.numbers.filter((y) => mine.includes(y)).length === n).length;
  const hits = { six: at(6), five: at(5), four: at(4) }, one = (past_hits: object, past_draws = 3099) => answer({ method: 'selecao', size: 7, decision: { past_hits, past_draws } });
  expect(hits.four).toBeGreaterThan(0);
  for (const bad of [answer({ method: 'selecao', size: 7 }), one({ ...hits, four: hits.four + 1 }), one({ ...hits, five: hits.five + 1 }), one({ ...hits, six: 1 + hits.six }), one(hits, 3098)]) {
    const r = await batch([bad]); expect(r.status).toBe(422); expect(r.json.error).toContain('acertos históricos');
  }
  expect((await batch([one(hits)])).json).toEqual({ saved: 1, repeated: 0 });
});
test('depois do horário do sorteio não entra previsão', async () => {
  const { json: t } = await hit(GET, { headers });
  await d.query(`update gs.draws set scheduled_at = now() - interval '1 minute' where number = 3100`);
  expect((await send({ kind: 'predictions', draw: t.draw, snapshotId: t.snapshotId, packageSha256: 'a'.repeat(64), modelSha256: null, runtime: {}, items: [answer()] })).status).toBe(422);
  await expect(d.query(
    `insert into gs.predictions (id, draw_number, draw_date, method, mode, ticket_size, candidate_size, engine_version, snapshot_id, history_sha256, package_sha256, numbers, response, response_sha256, runtime)
     values ($1,3100,$2,'ridge','snapshot',6,6,'1',$3,'x','x','{1,2,3,4,5,6}','{}','x','{}')`, [randomUUID(), day, t.snapshotId])).rejects.toThrow('antes do sorteio');
});
test('grava acertos só quando conferem com o resultado oficial', async () => {
  await batch([answer()]);
  await d.query(`update gs.draws set status = 'drawn', numbers = '{4,5,6,7,8,9}' where number = 3100`);
  const { json: t } = await hit(GET, { headers });
  expect(t.draw).toBeNull(); expect(t.toScore).toHaveLength(1);
  const score = (hits: number) => ({ kind: 'scores', items: [{ id: t.toScore[0].id, score: { actual_numbers: [4, 5, 6, 7, 8, 9], hits, prize_counts: { sena: 0, quina: 0, quadra: 0 } } }] });
  expect((await send(score(4))).status).toBe(422);
  expect((await send(score(3))).json).toEqual({ saved: 1 });
  expect((await hit(GET, { headers })).json.toScore).toHaveLength(0);
});
test('consenso inviável não é repetido com o mesmo histórico', async () => {
  const { json: t } = await hit(GET, { headers });
  await send({ kind: 'run', draw: 3100, ok: true, snapshotId: t.snapshotId, detail: { failures: [{ method: 'consensus', ticketSize: 7, candidateSize: 9, error: 'inviável' }] } });
  expect((await hit(GET, { headers })).json.combos).toHaveLength(75);
});
test('o leitor da CAIXA entende a resposta oficial arquivada no pacote', () => {
  const r = parseCaixa(JSON.parse(readFileSync(`${PACK}/reference/caixa_latest_20261229.json`, 'utf8')));
  expect(r).toMatchObject({ result: { number: 3099, date: '2026-12-15', numbers: [28, 30, 33, 43, 51, 57] }, next: { number: 3100, date: '2027-01-01' } });
  expect(historyCsv([r.result])).toContain('3099,2026-12-15,28,30,33,43,51,57\r\n');
});
