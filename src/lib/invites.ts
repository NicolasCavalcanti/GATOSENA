import { randomBytes, randomUUID, scrypt } from 'node:crypto';
import { sha256 } from './crypto';
import { db } from './db';
import { limitIp } from './limits';
import { audit } from './settings';

const OPEN = 'token_hash = $1 and used_at is null and expires_at > now()';
const hashPassword = (password: string) => new Promise<string>((ok, no) => {
  const salt = randomBytes(16);
  scrypt(password.normalize('NFKC'), salt, 64, { N: 2 ** 15, r: 8, p: 1, maxmem: 2 ** 26 }, (e, h) =>
    (e ? no(e) : ok(['scrypt', salt.toString('base64url'), h.toString('base64url')].join('$'))));
});

/** E-mail da pessoa convidada; null quando o convite não vale mais. */
export async function readInvite(token: string) {
  const [i] = await (await db()).query<{ email: string }>(`select email from gs.admin_invites where ${OPEN}`, [sha256(token)]);
  return i ?? null;
}

export async function acceptInvite(ip: string, token: string, password: string) {
  await limitIp('convite', ip, 10, 900);
  if (password.length < 14) throw new Error('Use uma senha com 14 ou mais caracteres.');
  if (!(await readInvite(token))) throw new Error('Este convite não vale mais.');
  const hash = await hashPassword(password);
  await (await db()).tx(async (q) => {
    const [used] = await q.query(`update gs.admin_invites set used_at = now() where ${OPEN} returning email`, [sha256(token)]);
    if (!used) throw new Error('Este convite não vale mais.');
    // Quem já tem conta não a perde por um convite: a redefinição continua só na linha de comando.
    const made = await q.query('insert into gs.admins (id, email, password_hash) values ($1,$2,$3) on conflict (email) do nothing returning id', [randomUUID(), used.email, hash]);
    if (!made.length) throw new Error('Já existe um acesso para este e-mail.');
    await audit(q, used.email, 'admin_criado', { reason: 'convite aceito' });
  });
}
