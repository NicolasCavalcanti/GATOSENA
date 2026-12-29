import { env } from './env';

export interface Queryable {
  query<T = Record<string, any>>(sql: string, params?: unknown[]): Promise<T[]>;
}
export interface Db extends Queryable {
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export async function connectPg(url: string): Promise<Db> {
  const { default: pg } = await import('pg');
  pg.types.setTypeParser(1082, (v) => v); // date como AAAA-MM-DD
  pg.types.setTypeParser(20, Number);
  const pool = new pg.Pool({
    connectionString: url, max: 5, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 8_000, statement_timeout: 15_000,
    ...(env.databaseCa ? { ssl: { ca: env.databaseCa } } : {}),
  });
  pool.on('error', (e) => console.error(JSON.stringify({ level: 'error', msg: 'db_pool', error: e.message })));
  return {
    query: async (s, p) => (await pool.query(s, p as any[])).rows as any,
    async tx(fn) {
      const c = await pool.connect();
      try {
        await c.query('begin');
        const r = await fn({ query: async (s, p) => (await c.query(s, p as any[])).rows as any });
        await c.query('commit');
        return r;
      } catch (e) {
        await c.query('rollback').catch(() => {});
        throw e;
      } finally { c.release(); }
    },
    close: () => pool.end(),
  };
}

/** Postgres embutido, só para desenvolvimento e testes sem DATABASE_URL. */
export async function connectEmbedded(dir?: string): Promise<Db> {
  const name = '@electric-sql/pglite';
  const { PGlite } = await import(/* @vite-ignore */ name);
  const lite = new PGlite(dir);
  await lite.waitReady;
  const { applyMigrations } = await import('./migrate');
  const db = wrapEmbedded(lite);
  await applyMigrations({ exec: (s) => lite.exec(s), query: db.query });
  return db;
}
export function wrapEmbedded(lite: any): Db & { clone(): Promise<Db> } {
  const opts = { parsers: { 1082: (v: string) => v, 20: Number } };
  return {
    query: async (s, p) => (await lite.query(s, p, opts)).rows as any,
    tx: (fn) => lite.transaction((t: any) => fn({ query: async (s, p) => (await t.query(s, p, opts)).rows as any })) as any,
    close: () => lite.close(),
    clone: async () => wrapEmbedded(await lite.clone()),
  };
}

let current: Promise<Db> | undefined;
export function db(): Promise<Db> {
  current ??= (env.databaseUrl ? connectPg(env.databaseUrl) : connectEmbedded(env.app === 'test' ? undefined : '.data/pg'))
    .catch((e) => { current = undefined; throw e; });
  return current;
}
export const setDb = (d: Db | undefined) => { current = d && Promise.resolve(d); };
