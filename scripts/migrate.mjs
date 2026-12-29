// Aplica db/migrations em ordem, cada arquivo em uma transação. Uso: DATABASE_URL=... npm run migrate
import { readdirSync, readFileSync } from 'node:fs';
import pg from 'pg';

if (!process.env.DATABASE_URL) { console.error('Defina DATABASE_URL.'); process.exit(1); }
const ca = process.env.DATABASE_CA?.replaceAll('\\n', '\n');
const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ...(ca ? { ssl: { ca } } : {}) });
await c.connect();
try {
  await c.query('create schema if not exists gs');
  await c.query('create table if not exists gs.migrations (name text primary key, applied_at timestamptz not null default now())');
  await c.query('select pg_advisory_lock(7262)');
  const done = new Set((await c.query('select name from gs.migrations')).rows.map((r) => r.name));
  const dir = new URL('../db/migrations/', import.meta.url);
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) {
    if (done.has(f)) continue;
    await c.query('begin');
    try {
      await c.query(readFileSync(new URL(f, dir), 'utf8'));
      await c.query('insert into gs.migrations (name) values ($1)', [f]);
      await c.query('commit');
      console.log('aplicada', f);
    } catch (e) { await c.query('rollback'); throw e; }
  }
  console.log('banco atualizado');
} finally { await c.end(); }
