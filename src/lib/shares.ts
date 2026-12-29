import { randomUUID } from 'node:crypto';
import { seal, sha256, token, unseal } from './crypto';
import { db } from './db';
import { currentDraw, isClosed, type DrawSnapshot } from './draws';
import { env } from './env';
import { ApiError } from './errors';
import { limit } from './limits';
import { track } from './metrics';
import { flags } from './settings';
import { loadExecution } from './simulations';
import { addDays, brDate, spInstant } from './time';

export interface ShareSnapshot { draw: DrawSnapshot; numberCount: number; numbers: number[]; generatedAt: string }
export interface ShareRow { id: string; public_id: string; snapshot: ShareSnapshot; expires_at: Date; revoked_at: Date | null; invalidated_at: Date | null; token_hash: string }

const url = (publicId: string) => `${env.siteUrl}/s/${publicId}`;
const existing = (s: ShareRow, managementToken?: string) => ({ publicId: s.public_id, url: url(s.public_id), expiresAt: s.expires_at.toISOString(), ...(managementToken ? { managementToken } : {}) });
/** 180 dias completos após a data do concurso, no calendário de São Paulo. */
export const shareExpiry = (drawDate: string) => spInstant(addDays(drawDate, 181));

export async function createShare(a: { sessionId: string; key: string; simulationId: string }) {
  const d = await db();
  const keyHash = sha256(a.key), payload = sha256(a.simulationId);
  const replay = async () => {
    const [i] = await d.query(`select i.payload_hash, i.sealed, i.share_id from gs.idempotency i where session_id = $1 and route = 'shares' and key_hash = $2 and expires_at > now()`, [a.sessionId, keyHash]);
    if (!i) return null;
    if (i.payload_hash !== payload) throw new ApiError('IDEMPOTENCY_CONFLICT');
    const [s] = await d.query<ShareRow>('select * from gs.shares where id = $1', [i.share_id]);
    if (!s || s.revoked_at) throw new ApiError('EXPIRED_OR_REVOKED');
    return { created: false, body: existing(s, i.sealed ? await unseal(i.sealed) : undefined) };
  };
  const again = await replay();
  if (again) return again;

  await limit(`share:${a.sessionId}`, 5);
  if (!(await flags()).sharing_enabled) throw new ApiError('SERVICE_UNAVAILABLE');
  const e = await loadExecution(a.simulationId, a.sessionId);
  if (e.status !== 'ready') throw new ApiError('SIMULATION_NOT_READY');

  const managementToken = token(), sealed = await seal(managementToken);
  const snapshot: ShareSnapshot = { draw: e.draw, numberCount: e.number_count, numbers: e.numbers!, generatedAt: e.generated_at!.toISOString() };
  const made = await d.tx(async (q) => {
    const [s] = await q.query<ShareRow>(
      `insert into gs.shares (id, public_id, session_id, execution_id, result_id, snapshot, token_hash, expires_at) values ($1,$2,$3,$4,$5,$6,$7,$8)
       on conflict (execution_id) where revoked_at is null do nothing returning *`,
      [randomUUID(), token(16), a.sessionId, e.id, e.result_id, JSON.stringify(snapshot), sha256(managementToken), shareExpiry(e.draw.date)]);
    if (!s) return null;
    await q.query(`delete from gs.idempotency where session_id = $1 and route = 'shares' and key_hash = $2`, [a.sessionId, keyHash]);
    await q.query(`insert into gs.idempotency (session_id, route, key_hash, payload_hash, share_id, sealed, expires_at) values ($1,'shares',$2,$3,$4,$5,$6)`,
      [a.sessionId, keyHash, payload, s.id, sealed, new Date(Date.now() + 86_400_000)]);
    return s;
  });
  if (made) {
    await track('public_link_created', String(e.number_count));
    return { created: true, body: existing(made, managementToken) };
  }
  const raced = await replay();
  if (raced) return raced;
  const [s] = await d.query<ShareRow>('select * from gs.shares where execution_id = $1 and revoked_at is null', [e.id]);
  if (!s) throw new ApiError('EXPIRED_OR_REVOKED');
  return { created: false, body: existing(s) };
}

export async function loadShare(publicId: string): Promise<ShareRow> {
  if (!/^[\w-]{22}$/.test(publicId)) throw new ApiError('NOT_FOUND');
  const [s] = await (await db()).query<ShareRow>('select s.*, r.invalidated_at from gs.shares s join gs.numerical_results r on r.id = s.result_id where public_id = $1', [publicId]);
  if (!s) throw new ApiError('NOT_FOUND');
  if (s.revoked_at || s.invalidated_at || +s.expires_at <= Date.now()) throw new ApiError('EXPIRED_OR_REVOKED', s.invalidated_at ? { fields: { motivo: 'invalidado' } } : {});
  return s;
}

export async function shareView(s: ShareRow) {
  const { draw } = s.snapshot;
  const now = await currentDraw(draw.number);
  const moved = !!now && (now.date !== draw.date || (!!now.scheduled_at && +now.scheduled_at !== +new Date(draw.scheduledAt)));
  const state = isClosed(now, draw.scheduledAt) ? ('draw_closed' as const) : moved ? ('draw_rescheduled' as const) : ('active' as const);
  const base = 'Combinação gerada por simulação. Não registra aposta nem garante acerto.';
  const extra = now && now.date !== draw.date ? ` A data oficial deste concurso mudou para ${brDate(now.date)}.` : state === 'draw_rescheduled' ? ' O horário oficial deste concurso mudou.' : '';
  return { publicId: s.public_id, ...s.snapshot, expiresAt: s.expires_at.toISOString(), state, notice: base + extra };
}

export async function revokeShare(publicId: string, credential: string | null) {
  if (!credential) throw new ApiError('INVALID_MANAGEMENT_TOKEN');
  const d = await db();
  const [s] = await d.query<ShareRow>('select * from gs.shares where public_id = $1 and token_hash = $2', [publicId, sha256(credential)]);
  if (!s) throw new ApiError('INVALID_MANAGEMENT_TOKEN');
  if (s.revoked_at || +s.expires_at <= Date.now()) throw new ApiError('EXPIRED_OR_REVOKED');
  await d.tx(async (q) => {
    await q.query(`update gs.shares set revoked_at = now(), revoked_by = 'titular' where id = $1`, [s.id]);
    await q.query('delete from gs.card_cache where share_id = $1', [s.id]);
    await q.query('update gs.idempotency set sealed = null where share_id = $1', [s.id]);
  });
}
