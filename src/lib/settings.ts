import { db, type Queryable } from './db';
export const FLAGS = ['simulation_enabled', 'sharing_enabled', 'support_enabled', 'ads_enabled', 'manual_confirmation_long'] as const;
export type Flag = (typeof FLAGS)[number];

export async function flags(): Promise<Record<Flag, boolean>> {
  const rows = await (await db()).query('select key, value from gs.settings where key = any($1)', [FLAGS as any]);
  const m = Object.fromEntries(rows.map((r) => [r.key, r.value === true]));
  return Object.fromEntries(FLAGS.map((f) => [f, m[f] ?? false])) as Record<Flag, boolean>;
}
export const audit = (q: Queryable, actor: string, action: string, o: { target?: string; reason?: string; detail?: unknown } = {}) =>
  q.query('insert into gs.audit_events (actor, action, target, reason, detail) values ($1,$2,$3,$4,$5)', [
    actor, action, o.target ?? null, o.reason ?? null, o.detail === undefined ? null : JSON.stringify(o.detail)]);
