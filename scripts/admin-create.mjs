// Cria ou redefine um administrador. Uso:
//   DATABASE_URL=... APP_SECRET=... ADMIN_PASSWORD='senha longa' npm run admin:create -- pessoa@exemplo.com
import { hkdfSync, randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { CompactEncrypt } from 'jose';
import { Secret, TOTP } from 'otpauth';
import pg from 'pg';

const email = process.argv[2]?.trim().toLowerCase(), { DATABASE_URL, APP_SECRET, ADMIN_PASSWORD } = process.env;
if (!email?.includes('@') || !DATABASE_URL || !APP_SECRET || (ADMIN_PASSWORD ?? '').length < 14) {
  console.error('Informe o e-mail, DATABASE_URL, APP_SECRET e ADMIN_PASSWORD com 14 ou mais caracteres.'); process.exit(1);
}
const salt = randomBytes(16);
const hash = `scrypt$${salt.toString('base64url')}$${scryptSync(ADMIN_PASSWORD.normalize('NFKC'), salt, 64, { N: 2 ** 15, r: 8, p: 1, maxmem: 2 ** 26 }).toString('base64url')}`;
const secret = new Secret({ size: 20 });
const key = new Uint8Array(hkdfSync('sha256', APP_SECRET, 'gatosena', 'seal-v1', 32));
const sealed = await new CompactEncrypt(new TextEncoder().encode(secret.base32)).setProtectedHeader({ alg: 'dir', enc: 'A256GCM' }).encrypt(key);
const ca = process.env.DATABASE_CA?.replaceAll('\\n', '\n');
const c = new pg.Client({ connectionString: DATABASE_URL, ...(ca ? { ssl: { ca } } : {}) });
await c.connect();
const { rows: [a] } = await c.query(`insert into gs.admins (id, email, password_hash, totp_sealed) values ($1,$2,$3,$4)
  on conflict (email) do update set password_hash = $3, totp_sealed = $4, last_totp_step = 0, active = true returning id`, [randomUUID(), email, hash, sealed]);
await c.query('delete from gs.admin_sessions where admin_id = $1', [a.id]);
await c.query(`insert into gs.audit_events (actor, action, target) values ('linha de comando','admin_criado',$1)`, [email]);
await c.end();
console.log('Administrador pronto. Cadastre este endereço no aplicativo autenticador e depois apague esta saída:');
console.log(new TOTP({ issuer: 'GatoSena', label: email, secret }).toString());
