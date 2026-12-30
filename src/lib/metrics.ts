import { db } from './db';
import { spDate } from './time';

/** Eventos medidos no navegador; só são enviados com consentimento para métricas. */
export const CLIENT_EVENTS = ['simulation_succeeded', 'copy_numbers_succeeded', 'share_options_opened', 'share_handoff',
  'whatsapp_open_requested', 'card_download_initiated', 'referral_landing', 'referred_simulation_completed'] as const;
export type ClientEvent = (typeof CLIENT_EVENTS)[number];
type ServerEvent = 'simulation_requested' | 'public_link_created' | 'card_rendered' | 'support_confirmed' | 'simulation_failed' | 'audience_brazil' | 'audience_abroad';

/** Contagem diária agregada, sem identificadores. */
export async function track(event: ClientEvent | ServerEvent, dim = '') {
  try {
    await (await db()).query(
      `insert into gs.metrics_daily (day, event, dim, count) values ($1,$2,$3,1)
       on conflict (day, event, dim) do update set count = gs.metrics_daily.count + 1`, [spDate(), event, dim]);
  } catch (e) {
    console.error(JSON.stringify({ level: 'warn', msg: 'metric_failed', event, error: (e as Error).message }));
  }
}
