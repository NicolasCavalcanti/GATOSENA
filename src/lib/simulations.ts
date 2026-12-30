import { randomUUID } from 'node:crypto';
import { sha256 } from './crypto';
import { db, type Queryable } from './db';
import { resolveDraw, snapshotBefore, toSnapshot, type DrawSnapshot } from './draws';
import { activeEngine, type EngineConfig } from './engine/configs';
import { engineAdapter } from './engine';
import type { EngineInput } from './engine/types';
import { env } from './env';
import { ApiError, MESSAGES, type ErrorCode } from './errors';
import { historyView, publishedHistoryId } from './history';
import { limit } from './limits';
import { track } from './metrics';
import { normalizeNumbers } from './numbers';
import { flags } from './settings';

const DAY = 86_400_000;
const WORK_LIMIT = 30_000;
/** Tempo que a requisição espera antes de responder 202. */
const INLINE_WAIT = 2_000;

export interface Execution {
  id: string; session_id: string; result_id: string; attempt: number; history_id: string | null;
  status: 'pending' | 'ready' | 'failed'; draw: DrawSnapshot; number_count: number; error_code: ErrorCode | null;
  generated_at: Date | null; expires_at: Date; numbers: number[] | null; deadline_at: Date; invalidated_at: Date | null;
}
const SELECT = `select e.*, r.numbers, r.deadline_at, r.invalidated_at from gs.executions e join gs.numerical_results r on r.id = e.result_id`;

export async function loadExecution(id: string, sessionId: string | null): Promise<Execution> {
  if (!sessionId || !/^[0-9a-f-]{36}$/.test(id)) throw new ApiError('NOT_FOUND');
  const d = await db();
  const load = async () => (await d.query<Execution>(`${SELECT} where e.id = $1 and e.session_id = $2`, [id, sessionId]))[0];
  let e = await load();
  if (!e) throw new ApiError('NOT_FOUND');
  if (+e.expires_at <= Date.now() || e.invalidated_at) throw new ApiError('EXPIRED_OR_REVOKED');
  if (e.status === 'pending' && +e.deadline_at <= Date.now()) {
    await finish(e.result_id, e.attempt, { error: 'GENERATION_TIMEOUT' });
    e = (await load())!;
  }
  return e;
}

export async function simulationView(e: Execution, requestId: string) {
  const base = { id: e.id, status: e.status, expiresAt: e.expires_at.toISOString() };
  if (e.status === 'pending') return base;
  if (e.status === 'failed') {
    const code = e.error_code ?? 'ENGINE_UNAVAILABLE';
    return { ...base, error: { code, message: MESSAGES[code], requestId } };
  }
  const [history, past] = await Promise.all([historyView(e.history_id), pastDraws(e.numbers!, e.draw.number)]);
  return { ...base, draw: e.draw, numbers: e.numbers!, numberCount: e.number_count, generatedAt: e.generated_at!.toISOString(), history, ...(past ? { pastDraws: past } : {}) };
}

/**
 * Confere a combinação com os concursos anteriores ao alvo. Para cada dezena, conta em quantos deles ela estava entre
 * os acertos quando a combinação inteira teve exatamente 4, 5 ou 6.
 */
export async function pastDraws(numbers: number[], before: number) {
  const d = await db(), hidden = env.isProduction ? "and source <> 'demo'" : '';
  const [[all], rows] = await Promise.all([
    d.query<{ n: number }>(`select count(*)::int n from gs.draws where status = 'drawn' and number < $1 ${hidden}`, [before]),
    d.query<{ hit: number[] }>(`select hit from (select array(select unnest(numbers) intersect select unnest($2::int[])) hit from gs.draws where status = 'drawn' and number < $1 ${hidden}) x where cardinality(hit) >= 4`, [before, numbers]),
  ]);
  if (!all?.n) return null;
  const count = (n: number, size: number) => rows.filter((r) => r.hit.length === size && r.hit.includes(n)).length;
  return { sampleSize: all.n, numbers: numbers.map((n) => ({ number: n, four: count(n, 4), five: count(n, 5), six: count(n, 6) })) };
}

/** Encerra uma tentativa. Só age sobre a tentativa ainda pendente, então respostas atrasadas são ignoradas. */
async function finish(resultId: string, attempt: number, out: { numbers: number[]; seed?: string; predictionId?: string } | { error: ErrorCode }) {
  const ok = 'numbers' in out;
  await (await db()).tx(async (q) => {
    const rows = await q.query(
      `update gs.numerical_results set status = $3, numbers = $4, seed = $5, error_code = $6, prediction_id = $7, completed_at = now()
       where id = $1 and attempt = $2 and status = 'pending' ${ok ? 'and deadline_at > now()' : ''} returning id`,
      [resultId, attempt, ok ? 'ready' : 'failed', ok ? out.numbers : null, ok ? out.seed ?? null : null, ok ? null : out.error, ok ? out.predictionId ?? null : null]);
    if (!rows.length) return;
    await q.query(
      `update gs.executions set status = $3, error_code = $4, generated_at = $5, expires_at = $6 where result_id = $1 and attempt = $2 and status = 'pending'`,
      [resultId, attempt, ok ? 'ready' : 'failed', ok ? null : out.error, ok ? new Date() : null, new Date(Date.now() + DAY)]);
  });
  if (!ok) await track('simulation_failed', out.error);
}

async function work(cfg: EngineConfig, input: EngineInput, resultId: string, attempt: number, deadline: number) {
  const signal = AbortSignal.timeout(Math.max(1, deadline - Date.now()));
  try {
    const expired = new Promise<never>((_, no) => signal.addEventListener('abort', () => no(signal.reason), { once: true }));
    const out = await Promise.race([engineAdapter(cfg.adapter)!.generate(input, signal), expired]);
    const numbers = normalizeNumbers(out?.numbers, input.numberCount);
    if (!numbers) throw new Error('saída do motor inválida');
    await finish(resultId, attempt, { numbers, seed: out.seed === undefined ? undefined : String(out.seed), predictionId: out.predictionId });
  } catch (e) {
    console.error(JSON.stringify({ level: 'error', msg: 'engine_failed', count: input.numberCount, error: (e as Error).message }));
    await finish(resultId, attempt, { error: signal.aborted ? 'GENERATION_TIMEOUT' : 'ENGINE_UNAVAILABLE' });
  }
}

async function claimResult(q: Queryable, draw: number, count: number, cfg: EngineConfig, snapshot: string) {
  const deadline = new Date(Date.now() + WORK_LIMIT);
  const [created] = await q.query(
    `insert into gs.numerical_results (id, draw_number, number_count, engine_config_id, snapshot_id, status, deadline_at)
     values ($1,$2,$3,$4,$5,'pending',$6) on conflict (draw_number, number_count, engine_config_id, snapshot_id) do nothing returning *`,
    [randomUUID(), draw, count, cfg.id, snapshot, deadline]);
  if (created) return { row: created, owner: true };
  const [row] = await q.query(
    `select * from gs.numerical_results where draw_number = $1 and number_count = $2 and engine_config_id = $3 and snapshot_id = $4 for update`, [draw, count, cfg.id, snapshot]);
  if (row!.invalidated_at) throw new ApiError('ENGINE_UNAVAILABLE'); // resultado invalidado não é trocado em silêncio
  if (row!.status === 'ready' || (row!.status === 'pending' && +row!.deadline_at > Date.now())) return { row: row!, owner: false };
  if (row!.status === 'pending') await q.query(`update gs.executions set status = 'failed', error_code = 'GENERATION_TIMEOUT' where result_id = $1 and status = 'pending'`, [row!.id]);
  const [again] = await q.query(
    `update gs.numerical_results set status = 'pending', attempt = attempt + 1, deadline_at = $2, error_code = null, completed_at = null where id = $1 returning *`, [row!.id, deadline]);
  return { row: again!, owner: true };
}

export interface CreateArgs { sessionId: string; key: string; drawId: string; numberCount: number; keepAlive: (p: Promise<unknown>) => void }

export async function createSimulation(a: CreateArgs): Promise<{ execution: Execution; replay: boolean }> {
  const d = await db();
  const route = 'simulations', keyHash = sha256(a.key), payload = sha256(JSON.stringify([a.drawId, a.numberCount]));
  const replay = async () => {
    const [i] = await d.query('select * from gs.idempotency where session_id = $1 and route = $2 and key_hash = $3 and expires_at > now()', [a.sessionId, route, keyHash]);
    if (!i) return null;
    if (i.payload_hash !== payload) throw new ApiError('IDEMPOTENCY_CONFLICT');
    const execution = await loadExecution(i.execution_id, a.sessionId);
    if (execution.status === 'failed') throw new ApiError(execution.error_code ?? 'ENGINE_UNAVAILABLE');
    return { execution, replay: true };
  };
  const again = await replay();
  if (again) return again;

  await limit(`sim:${a.sessionId}`, 10);
  if (!(await flags()).simulation_enabled) throw new ApiError('SERVICE_UNAVAILABLE');
  const draw = await resolveDraw(a.drawId);
  const cfg = await activeEngine();
  if (!cfg) throw new ApiError('ENGINE_UNAVAILABLE');
  if (!cfg.supported.includes(a.numberCount)) throw new ApiError('UNSUPPORTED_NUMBER_COUNT', { fields: { numberCount: MESSAGES.UNSUPPORTED_NUMBER_COUNT } });

  const id = randomUUID();
  const made = await d.tx(async (q) => {
    const data = await snapshotBefore(q, draw.number);
    const { row, owner } = await claimResult(q, draw.number, a.numberCount, cfg, data.id);
    const ready = row.status === 'ready';
    await q.query(
      `insert into gs.executions (id, session_id, result_id, attempt, history_id, status, draw, number_count, generated_at, expires_at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [id, a.sessionId, row.id, row.attempt, await publishedHistoryId(q, cfg.id, a.numberCount), ready ? 'ready' : 'pending', JSON.stringify(toSnapshot(draw)), a.numberCount, ready ? new Date() : null, new Date(Date.now() + DAY)]);
    await q.query('delete from gs.idempotency where session_id = $1 and route = $2 and key_hash = $3 and expires_at <= now()', [a.sessionId, route, keyHash]);
    const won = await q.query(
      `insert into gs.idempotency (session_id, route, key_hash, payload_hash, execution_id, expires_at) values ($1,$2,$3,$4,$5,$6) on conflict do nothing returning route`,
      [a.sessionId, route, keyHash, payload, id, new Date(Date.now() + DAY)]);
    if (!won.length) throw new LostRace();
    return { row, owner, data };
  }).catch((e) => { if (e instanceof LostRace) return null; throw e; });
  if (!made) return (await replay())!;

  await track('simulation_requested', String(a.numberCount));
  if (made.owner) {
    const { row, data } = made;
    const job = work(cfg, {
      draw: { number: draw.number, date: draw.date }, numberCount: a.numberCount, version: cfg.version, params: cfg.params,
      data: { snapshotId: data.id, lastDraw: data.lastDraw, results: data.results },
    }, row.id, row.attempt, +row.deadline_at).catch((e) => console.error(JSON.stringify({ level: 'error', msg: 'work_failed', error: e.message })));
    a.keepAlive(job);
    await Promise.race([job, new Promise((r) => setTimeout(r, INLINE_WAIT))]);
  }
  const execution = await loadExecution(id, a.sessionId);
  if (execution.status === 'failed') throw new ApiError(execution.error_code ?? 'ENGINE_UNAVAILABLE');
  return { execution, replay: false };
}
class LostRace extends Error {}
