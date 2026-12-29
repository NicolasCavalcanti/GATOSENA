import { db } from './db';
/** Aplica os prazos de retenção da seção 18. Seguro para repetir. */
export async function cleanup() {
  const d = await db();
  const n = async (sql: string) => (await d.query(`with x as (${sql} returning 1) select count(*)::int n from x`))[0]!.n as number;
  return {
    idempotencia: await n('delete from gs.idempotency where expires_at <= now()'),
    // A linha da execução sai; o resultado numérico interno permanece como evidência.
    execucoes: await n('delete from gs.executions where expires_at <= now()'),
    sessoes: await n('delete from gs.sessions where expires_at <= now()'),
    links: await n(`delete from gs.shares where expires_at <= now() - interval '30 days' or revoked_at <= now() - interval '30 days'`),
    imagens: await n('delete from gs.card_cache c using gs.shares s where s.id = c.share_id and (s.expires_at <= now() or s.revoked_at is not null)'),
    limites: await n(`delete from gs.rate_limits where window_start < now() - interval '1 day'`),
    metricas: await n(`delete from gs.metrics_daily where day < current_date - interval '13 months'`),
    acessos: await n('delete from gs.admin_sessions where expires_at <= now()'),
  };
}
