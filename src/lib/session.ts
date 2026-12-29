import { randomUUID } from 'node:crypto';
import type { AstroCookies } from 'astro';
import { sha256, token } from './crypto';
import { db } from './db';
import { env } from './env';

export const SESSION_COOKIE = 'gatosena_session';
const MAX_AGE = 30 * 86_400;

export async function readSession(cookies: AstroCookies): Promise<string | null> {
  const t = cookies.get(SESSION_COOKIE)?.value;
  if (!t) return null;
  const [s] = await (await db()).query('select id from gs.sessions where token_hash = $1 and expires_at > now()', [sha256(t)]);
  return s?.id ?? null;
}
export async function ensureSession(cookies: AstroCookies) {
  if (await readSession(cookies)) return;
  const t = token();
  await (await db()).query('insert into gs.sessions (id, token_hash, expires_at) values ($1,$2,$3)', [randomUUID(), sha256(t), new Date(Date.now() + MAX_AGE * 1000)]);
  cookies.set(SESSION_COOKIE, t, { httpOnly: true, secure: env.isProduction || env.app === 'staging' || env.siteUrl.startsWith('https:'), sameSite: 'lax', path: '/', maxAge: MAX_AGE });
}
