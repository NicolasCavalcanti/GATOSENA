import { randomUUID } from 'node:crypto';
import { sha256 } from './crypto';
import { db, type Queryable } from './db';
import { env } from './env';
import { ApiError } from './errors';
import { saveMoney } from './prizes';
import { audit, flags } from './settings';
import { caixa } from './source/caixa';
import { demo } from './source/demo';
import type { OfficialResult, SourceAdapter, SourceData } from './source/types';
import { spDate } from './time';

export interface DrawRow {
  number: number; date: string; scheduled_at: Date | null; status: 'upcoming' | 'drawn';
  numbers: number[] | null; source: string; confirmed_at: Date; time_confirmed_by: string | null;
}
export interface DrawSnapshot { id: string; number: number; date: string; scheduledAt: string }

const MIN = 60_000;
export const drawId = (d: { number: number; date: string }) => `${d.number}-${d.date.replaceAll('-', '')}`;
export const toSnapshot = (d: DrawRow): DrawSnapshot => ({ id: drawId(d), number: d.number, date: d.date, scheduledAt: d.scheduled_at!.toISOString() });

/** Idade máxima da confirmação: 30 min; 5 min nas duas horas antes e depois do sorteio. */
export function maxAge(scheduled: Date | null, now = Date.now()) {
  return scheduled && now >= +scheduled - 120 * MIN && now <= +scheduled + 120 * MIN ? 5 * MIN : 30 * MIN;
}
/** Com a chave ligada, a confirmação feita por um administrador vale até o sorteio, sem depender da fonte. */
const isFresh = (d: DrawRow, now: number, manual: boolean) =>
  (manual && d.source === 'admin' && !!d.time_confirmed_by) || now - +d.confirmed_at <= maxAge(d.scheduled_at, now);
const manualLong = async () => (await flags()).manual_confirmation_long;
const hidden = () => (env.isProduction ? "and source <> 'demo'" : '');

async function upcomingRows(q: Queryable) {
  return q.query<DrawRow>(`select * from gs.draws where status = 'upcoming' ${hidden()} and (scheduled_at is null or scheduled_at > now()) order by date, number`);
}

function adapter(): SourceAdapter | null {
  return env.sourceMode === 'caixa' ? caixa : env.sourceMode === 'demo' ? demo : null;
}

/** Grava dados já validados. Divergências com um resultado gravado não sobrescrevem a base. */
export async function applySource(q: Queryable, data: SourceData, origin: 'caixa' | 'admin' | 'demo', actor: string) {
  for (const r of data.results) {
    const [old] = await q.query<DrawRow>('select * from gs.draws where number = $1 for update', [r.number]);
    if (old?.status === 'drawn') {
      if (old.date !== r.date || String(old.numbers) !== String(r.numbers)) {
        throw new Error(`concurso ${r.number} diverge do resultado gravado`);
      }
      continue;
    }
    await q.query(
      `insert into gs.draws (number, date, status, numbers, source, confirmed_at) values ($1,$2,'drawn',$3,$4,now())
       on conflict (number) do update set date = $2, status = 'drawn', numbers = $3, source = $4, confirmed_at = now(), updated_at = now()`,
      [r.number, r.date, r.numbers, origin]);
  }
  if (data.next) {
    const n = data.next;
    const [old] = await q.query<DrawRow>('select * from gs.draws where number = $1 for update', [n.number]);
    if (old?.status === 'drawn') throw new Error('próximo concurso já consta como sorteado');
    const moved = old && old.date !== n.date;
    if (moved) await audit(q, actor, 'concurso_reagendado', { target: String(n.number), detail: { de: old.date, para: n.date } });
    const time = n.scheduledAt ?? (old && !moved ? old.scheduled_at : null);
    const by = n.scheduledAt ? actor : old && !moved ? old.time_confirmed_by : null;
    await q.query(
      `insert into gs.draws (number, date, scheduled_at, status, source, confirmed_at, time_confirmed_by) values ($1,$2,$3,'upcoming',$4,now(),$5)
       on conflict (number) do update set date = $2, scheduled_at = $3, source = $4, confirmed_at = now(), time_confirmed_by = $5, updated_at = now()`,
      [n.number, n.date, time, origin, by]);
  }
  if (data.money) await saveMoney(q, data.money, origin);
}

/** Consulta a fonte respeitando intervalo mínimo, trava entre processos e recuo após falhas. */
export async function refreshSource(force = false): Promise<'updated' | 'skipped' | 'failed'> {
  const a = adapter();
  if (!a) return 'skipped';
  const d = await db();
  const [state] = await d.query('select * from gs.source_state where id = 1');
  const [next] = await d.query<DrawRow>(`select * from gs.draws where source <> 'admin' and scheduled_at > now() - interval '2 hours' order by date limit 1`);
  const gap = state!.failures ? Math.min(60, 5 * 2 ** (state!.failures - 1)) * MIN : force ? MIN : maxAge(next?.scheduled_at ?? null);
  const [lease] = await d.query(
    `update gs.source_state set lease_until = now() + interval '30 seconds', last_attempt_at = now()
     where id = 1 and lease_until < now() and (last_attempt_at is null or last_attempt_at <= $1) returning id`,
    [new Date(Date.now() - gap)]);
  if (!lease) return 'skipped';
  try {
    const [k] = await d.query<{ n: number | null }>(`select max(number) n from gs.draws where status = 'drawn' and source <> 'demo'`);
    const data = await a.fetch(k?.n ?? null);
    await d.tx((q) => applySource(q, data, a.origin, `fonte:${a.origin}`));
    await d.query(`update gs.source_state set last_success_at = now(), failures = 0, last_error = null, lease_until = 'epoch' where id = 1`);
    return 'updated';
  } catch (e) {
    const msg = (e as Error).message.slice(0, 200);
    console.error(JSON.stringify({ level: 'error', msg: 'source_failed', error: msg }));
    await d.query(`update gs.source_state set failures = least(failures + 1, 10), last_error = $1, lease_until = 'epoch' where id = 1`, [msg]);
    if (msg.includes('diverge')) await audit(d, `fonte:${a.origin}`, 'fonte_divergente', { reason: msg });
    return 'failed';
  }
}

/** Concursos futuros com data, horário e confirmação recente. */
export async function upcomingDraws(): Promise<DrawRow[]> {
  const d = await db(), manual = await manualLong();
  const pick = async () => (await upcomingRows(d)).filter((r) => r.scheduled_at && isFresh(r, Date.now(), manual));
  let rows = await pick();
  if (!rows.length) { await refreshSource(); rows = await pick(); }
  return rows;
}

/** Próximo concurso para exibir na página, sem consultar a fonte. */
export async function peekNextDraw(): Promise<DrawRow | null> {
  const rows = (await upcomingRows(await db())).filter((r) => r.scheduled_at);
  return rows[0] ?? null;
}

export async function resolveDraw(id: string): Promise<DrawRow> {
  const m = id.match(/^(\d{1,7})-(\d{4})(\d{2})(\d{2})$/);
  if (!m) throw new ApiError('DRAW_CHANGED', { fields: { drawId: 'Escolha uma data da lista.' } });
  const load = async () => (await (await db()).query<DrawRow>(`select * from gs.draws where number = $1 ${hidden()}`, [Number(m[1])]))[0];
  const manual = await manualLong();
  let row = await load();
  if (row && row.status === 'upcoming' && !isFresh(row, Date.now(), manual)) { await refreshSource(); row = await load(); }
  if (!row) throw new ApiError('DRAW_CHANGED', { fields: { drawId: 'Escolha uma data da lista.' } });
  if (row.status === 'drawn' || (row.scheduled_at && +row.scheduled_at <= Date.now())) throw new ApiError('DRAW_CLOSED', { fields: { drawId: 'Este concurso já foi encerrado.' } });
  if (row.date !== `${m[2]}-${m[3]}-${m[4]}`) throw new ApiError('DRAW_CHANGED', { fields: { drawId: 'A data deste concurso mudou.' } });
  if (!row.scheduled_at || !isFresh(row, Date.now(), manual)) throw new ApiError('SOURCE_UNAVAILABLE');
  return row;
}

/** Base imutável com os resultados anteriores ao concurso alvo. */
export async function snapshotBefore(q: Queryable, target: number): Promise<{ id: string; lastDraw: number; results: OfficialResult[] }> {
  const rows = await q.query<DrawRow>(`select number, date, numbers from gs.draws where status = 'drawn' and number < $1 ${hidden()} order by number`, [target]);
  const results = rows.map((r) => ({ number: r.number, date: r.date, numbers: r.numbers! }));
  const hash = sha256(JSON.stringify(results));
  await q.query('insert into gs.data_snapshots (id, hash, last_draw, draw_count, results) values ($1,$2,$3,$4,$5) on conflict (hash) do nothing',
    [randomUUID(), hash, results.at(-1)?.number ?? 0, results.length, JSON.stringify(results)]);
  const [s] = await q.query('select id, last_draw from gs.data_snapshots where hash = $1', [hash]);
  return { id: s!.id, lastDraw: s!.last_draw, results };
}

export async function currentDraw(number: number) {
  const [r] = await (await db()).query<DrawRow>('select * from gs.draws where number = $1', [number]);
  return r ?? null;
}
export const isClosed = (d: DrawRow | null, fallback: string) =>
  d?.status === 'drawn' || +(d?.scheduled_at ?? new Date(fallback)) <= Date.now() || (!!d && !d.scheduled_at && d.date < spDate());
