import { db } from './db';
import { env } from './env';
/** Pendências que impedem a publicação definitiva (seção 24 do requisito). */
export async function launchPending(): Promise<string[]> {
  const d = await db(), p: string[] = [];
  const [e] = await d.query('select cardinality(supported) n from gs.engine_configs where published');
  if (!e) p.push('Motor não homologado e publicado. A geração fica indisponível.');
  else if (e.n < 15) p.push(`Motor cobre ${e.n} de 15 quantidades.`);
  const [r] = await d.query(`select params->>'method' m, version from gs.engine_configs where published and adapter = 'registro'`);
  if (r) {
    if (!env.motorToken) p.push('MOTOR_TOKEN não definido: o processo do motor não consegue registrar previsões.');
    const [c] = await d.query(`select d.number, (select count(*)::int from gs.predictions x where x.draw_number = d.number and x.draw_date = d.date and x.method = $1 and x.candidate_size = x.ticket_size) n from gs.draws d where d.status = 'upcoming' order by d.number limit 1`, [r.m]);
    if (c && c.n < 15) p.push(`O motor ainda não calculou o concurso ${c.number} (${c.n} de 15 quantidades).`);
  }
  const [h] = await d.query(`select count(*)::int n, coalesce(max(number), 0) m from gs.draws where status = 'drawn' and source <> 'demo'`);
  if (!h!.n) p.push('Nenhum resultado oficial gravado. O site informa que o histórico está indisponível.');
  else if (h!.n < h!.m) p.push(`Faltam ${h!.m - h!.n} resultados de concursos anteriores. A conferência histórica das combinações fica incompleta.`);
  const [u] = await d.query(`select 1 from gs.draws where status = 'upcoming' and scheduled_at > now()`);
  if (!u) p.push('Nenhum concurso futuro com horário confirmado.');
  if (!env.operator.name) p.push('OPERATOR_NAME não definido: termos e privacidade ficam sem o responsável pelos dados pessoais.');
  if (!env.operator.email) p.push('CONTACT_EMAIL não definido: a página de contato fica sem canal.');
  if (!env.cronSecret) p.push('CRON_SECRET não definido: atualização e retenção não rodam sozinhas.');
  if (!env.isProduction) p.push(`Ambiente ${env.app}: buscadores estão bloqueados de propósito.`);
  return p;
}
