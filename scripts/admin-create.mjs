// Cria ou redefine um administrador. Uso:
//   DATABASE_URL=... ADMIN_PASSWORD='senha longa' npm run admin:create -- pessoa@exemplo.com
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import pg from 'pg';

const email = process.argv[2]?.trim().toLowerCase(), { DATABASE_URL, ADMIN_PASSWORD } = process.env;
if (!email?.includes('@') || !DATABASE_URL || (ADMIN_PASSWORD ?? '').length < 14) {
  console.error('Informe o e-mail, DATABASE_URL e ADMIN_PASSWORD com 14 ou mais caracteres.'); process.exit(1);
}
const salt = randomBytes(16);
const hash = `scrypt$${salt.toString('base64url')}$${scryptSync(ADMIN_PASSWORD.normalize('NFKC'), salt, 64, { N: 2 ** 15, r: 8, p: 1, maxmem: 2 ** 26 }).toString('base64url')}`;
const ca = process.env.DATABASE_CA?.replaceAll('\\n', '\n');
const c = new pg.Client({ connectionString: DATABASE_URL, ...(ca ? { ssl: { ca } } : {}) });
await c.connect();
const { rows: [a] } = await c.query(`insert into gs.admins (id, email, password_hash) values ($1,$2,$3)
  on conflict (email) do update set password_hash = $3, active = true returning id`, [randomUUID(), email, hash]);
await c.query('delete from gs.admin_sessions where admin_id = $1', [a.id]);
await c.query(`insert into gs.audit_events (actor, action, target) values ('linha de comando','admin_criado',$1)`, [email]);
await c.end();
console.log('Administrador pronto. Entre em /admin/entrar com o e-mail e a senha.');
