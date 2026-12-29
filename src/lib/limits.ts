import { db } from './db';
import { keyed } from './crypto';
import { ApiError } from './errors';
import { spDate } from './time';

export async function limit(bucket: string, max: number, seconds = 60) {
  const now = Date.now(), start = Math.floor(now / (seconds * 1000)) * seconds * 1000;
  const [r] = await (await db()).query<{ count: number }>(
    `insert into gs.rate_limits (bucket, window_start) values ($1, $2)
     on conflict (bucket, window_start) do update set count = gs.rate_limits.count + 1 returning count`,
    [bucket, new Date(start)]);
  if (r!.count > max) throw new ApiError('RATE_LIMITED', { retryAfter: Math.max(1, Math.ceil((start + seconds * 1000 - now) / 1000)) });
}
/** Limite agregado por rede. O IP nunca é gravado: só um HMAC que muda a cada dia. */
export const limitIp = (scope: string, ip: string, max: number, seconds = 60) =>
  limit(`${scope}:ip:${keyed(`${spDate()}|${ip}`).slice(0, 24)}`, max, seconds);
