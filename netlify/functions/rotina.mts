// A cada 5 minutos: atualiza a fonte quando devido e aplica a retenção.
declare const Netlify: { env: { get(k: string): string | undefined } };
export default async () => {
  const r = await fetch(`${Netlify.env.get('SITE_URL')}/api/internal/cron`, { method: 'POST', headers: { authorization: `Bearer ${Netlify.env.get('CRON_SECRET')}` } });
  if (!r.ok) throw new Error(`rotina respondeu ${r.status}`);
};
export const config = { schedule: '*/5 * * * *' };
