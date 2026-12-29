import { randomBytes, randomUUID, scrypt } from 'node:crypto';
import { Secret, TOTP } from 'otpauth';
import { seal, sha256, unseal } from './crypto';
import { db } from './db';
import { limitIp } from './limits';
import { audit } from './settings';

const OPEN = 'token_hash = $1 and used_at is null and expires_at > now()';
const hashPassword = (password: string) => new Promise<string>((ok, no) => {
  const salt = randomBytes(16);
  scrypt(password.normalize('NFKC'), salt, 64, { N: 2 ** 15, r: 8, p: 1, maxmem: 2 ** 26 }, (e, h) =>
    (e ? no(e) : ok(['scrypt', salt.toString('base64url'), h.toString('base64url')].join('$'))));
});

/** Dados para a pessoa convidada cadastrar o autenticador; null quando o convite não vale mais. */
export async function readInvite(token: string) {
  const d = await db(), h = sha256(token);
  if (!(await d.query(`select 1 from gs.admin_invites where ${OPEN}`, [h])).length) return null;
  await d.query(`update gs.admin_invites set totp_sealed = coalesce(totp_sealed, $2) where ${OPEN}`, [h, await seal(new Secret({ size: 20 }).base32)]);
  const [i] = await d.query(`select email, totp_sealed from gs.admin_invites where ${OPEN}`, [h]);
  if (!i) return null;
  const secret = await unseal(i.totp_sealed);
  return { email: i.email as string, secret, uri: new TOTP({ issuer: 'GatoSena', label: i.email, secret: Secret.fromBase32(secret) }).toString() };
}

export async function acceptInvite(ip: string, token: string, password: string, code: string) {
  await limitIp('convite', ip, 10, 900);
  if (password.length < 14) throw new Error('Use uma senha com 14 ou mais caracteres.');
  const i = await readInvite(token);
  if (!i) throw new Error('Este convite não vale mais.');
  if (!/^\d{6}$/.test(code) || new TOTP({ secret: Secret.fromBase32(i.secret) }).validate({ token: code, window: 1 }) === null) throw new Error('O código do autenticador não confere.');
  const hash = await hashPassword(password);
  await (await db()).tx(async (q) => {
    const [used] = await q.query(`update gs.admin_invites set used_at = now() where ${OPEN} returning email, totp_sealed`, [sha256(token)]);
    if (!used) throw new Error('Este convite não vale mais.');
    // Quem já tem conta não a perde por um convite: a redefinição continua só na linha de comando.
    const made = await q.query('insert into gs.admins (id, email, password_hash, totp_sealed) values ($1,$2,$3,$4) on conflict (email) do nothing returning id', [randomUUID(), used.email, hash, used.totp_sealed]);
    if (!made.length) throw new Error('Já existe um acesso para este e-mail.');
    await q.query('update gs.admin_invites set totp_sealed = null where token_hash = $1', [sha256(token)]);
    await audit(q, used.email, 'admin_criado', { reason: 'convite aceito' });
  });
}
