import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Usado só pelo banco embutido de desenvolvimento e pelos testes. Em produção: npm run migrate. */
export async function applyMigrations(c: { exec(s: string): Promise<unknown>; query(s: string, p?: unknown[]): Promise<any[]> }) {
  await c.exec('create schema if not exists gs; create table if not exists gs.migrations (name text primary key, applied_at timestamptz not null default now())');
  const done = new Set((await c.query('select name from gs.migrations')).map((r) => r.name));
  const dir = join(process.cwd(), 'db/migrations');
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) {
    if (done.has(f)) continue;
    await c.exec(readFileSync(join(dir, f), 'utf8'));
    await c.query('insert into gs.migrations (name) values ($1)', [f]);
  }
}
