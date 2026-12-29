import { db } from './db';
import { env } from './env';
/** Pendências que impedem a publicação definitiva (seção 24 do requisito). */
export async function launchPending(): Promise<string[]> {
  const d = await db(), p: string[] = [];
  const [e] = await d.query('select cardinality(supported) n from gs.engine_configs where published');
  if (!e) p.push('Motor não homologado e publicado. A geração fica indisponível.');
  else if (e.n < 15) p.push(`Motor cobre ${e.n} de 15 quantidades.`);
  const [h] = await d.query('select count(*)::int n from gs.history_snapshots where published');
  if (!h!.n) p.push('Nenhum histórico validado publicado. O site informa a indisponibilidade.');
  const [u] = await d.query(`select 1 from gs.draws where status = 'upcoming' and scheduled_at > now()`);
  if (!u) p.push('Nenhum concurso futuro com horário confirmado.');
  if (!env.operator.name || !env.operator.document) p.push('OPERATOR_NAME e OPERATOR_DOCUMENT não definidos: termos e privacidade ficam sem responsável.');
  if (!env.operator.email) p.push('CONTACT_EMAIL não definido: a página de contato fica sem canal.');
  if (!env.cronSecret) p.push('CRON_SECRET não definido: atualização e retenção não rodam sozinhas.');
  if (!env.isProduction) p.push(`Ambiente ${env.app}: buscadores estão bloqueados de propósito.`);
  return p;
}
