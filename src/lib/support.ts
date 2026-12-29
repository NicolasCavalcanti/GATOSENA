import { randomUUID } from 'node:crypto';
import { db } from './db';
import { track } from './metrics';

export interface SupportEvent { eventId: string; paymentRef: string; status: 'confirmed' | 'refunded'; amountCents: number; currency: string }
export interface SupportProvider {
  name: string;
  /** Cria a cobrança no prestador e devolve o endereço do checkout hospedado. */
  createCheckout(amountCents: number): Promise<string>;
  /** Verifica a assinatura do aviso. Lança erro quando não é autêntico. */
  verifyWebhook(req: Request): Promise<SupportEvent>;
}
/** Nenhum prestador foi definido. Registre a implementação aqui depois da definição financeira (docs/OPERACAO.md). */
export const supportProvider: SupportProvider | null = null as SupportProvider | null;

/** Registra um aviso já verificado, uma única vez. Um estorno prevalece sobre confirmações atrasadas. */
export async function applySupportEvent(provider: string, e: SupportEvent) {
  const confirmed = await (await db()).tx(async (q) => {
    const fresh = await q.query('insert into gs.support_events (provider, event_id) values ($1,$2) on conflict do nothing returning event_id', [provider, e.eventId]);
    if (!fresh.length) return false;
    const [p] = await q.query(
      `insert into gs.support_payments as p (id, provider, provider_ref, amount_cents, currency, status) values ($1,$2,$3,$4,$5,$6)
       on conflict (provider, provider_ref) do update set status = case when p.status = 'refunded' then 'refunded' else excluded.status end, updated_at = now()
       returning (xmax = 0) as novo`, [randomUUID(), provider, e.paymentRef, e.amountCents, e.currency, e.status]);
    return p!.novo && e.status === 'confirmed';
  });
  if (confirmed) await track('support_confirmed');
}
