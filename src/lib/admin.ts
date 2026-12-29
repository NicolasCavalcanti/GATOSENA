import { scrypt, timingSafeEqual } from 'node:crypto';
import type { AstroCookies } from 'astro';
import { Secret, TOTP } from 'otpauth';
import { sha256, token, unseal } from './crypto';
import { db } from './db';
import { env } from './env';
import { limit, limitIp } from './limits';
import { audit } from './settings';

export const ADMIN_COOKIE = 'gatosena_admin';
const HOURS = 8;
export interface Admin { id: string; email: string }

const verifyPassword = (password: string, stored: string) => new Promise<boolean>((ok, no) => {
  const [, salt, hash] = stored.split('$');
  const want = Buffer.from(hash!, 'base64url');
  scrypt(password.normalize('NFKC'), Buffer.from(salt!, 'base64url'), want.length, { N: 2 ** 15, r: 8, p: 1, maxmem: 2 ** 26 }, (e, got) => (e ? no(e) : ok(timingSafeEqual(got, want))));
});
const DUMMY = `scrypt$${Buffer.alloc(16).toString('base64url')}$${Buffer.alloc(64).toString('base64url')}`;

export async function login(cookies: AstroCookies, ip: string, email: string, password: string, code: string): Promise<boolean> {
  const d = await db(), mail = email.trim().toLowerCase();
  await limitIp('admin', ip, 10, 900);
  await limit(`admin:${sha256(mail).slice(0, 24)}`, 8, 900);
  const [a] = await d.query('select * from gs.admins where email = $1 and active', [mail]);
  const passOk = await verifyPassword(password, a?.password_hash ?? DUMMY);
  let step: number | null = null;
  if (a && passOk && /^\d{6}$/.test(code)) {
    const totp = new TOTP({ secret: Secret.fromBase32(await unseal(a.totp_sealed)) });
    const delta = totp.validate({ token: code, window: 1 });
    if (delta !== null) step = Math.floor(Date.now() / 30_000) + delta;
  }
  // Cada código vale uma única vez.
  const used = step !== null && (await d.query('update gs.admins set last_totp_step = $2 where id = $1 and last_totp_step < $2 returning id', [a!.id, step])).length > 0;
  if (!used) { await audit(d, 'anônimo', 'admin_login_recusado', { target: a ? mail : 'conta desconhecida' }); return false; }
  const t = token();
  await d.query('insert into gs.admin_sessions (token_hash, admin_id, expires_at) values ($1,$2,$3)', [sha256(t), a!.id, new Date(Date.now() + HOURS * 3_600_000)]);
  await audit(d, mail, 'admin_login');
  cookies.set(ADMIN_COOKIE, t, { httpOnly: true, secure: env.siteUrl.startsWith('https:'), sameSite: 'strict', path: '/', maxAge: HOURS * 3600 });
  return true;
}
export async function currentAdmin(cookies: AstroCookies): Promise<Admin | null> {
  const t = cookies.get(ADMIN_COOKIE)?.value;
  if (!t) return null;
  const [a] = await (await db()).query<Admin>('select a.id, a.email from gs.admin_sessions s join gs.admins a on a.id = s.admin_id where s.token_hash = $1 and s.expires_at > now() and a.active', [sha256(t)]);
  return a ?? null;
}
export async function logout(cookies: AstroCookies) {
  const t = cookies.get(ADMIN_COOKIE)?.value;
  if (t) await (await db()).query('delete from gs.admin_sessions where token_hash = $1', [sha256(t)]);
  cookies.delete(ADMIN_COOKIE, { path: '/' });
}
