import { db, type Queryable } from './db';
import { env } from './env';
import type { DrawMoney } from './source/types';

/** Preço da aposta simples, conferido em 30/12/2026. */
export const PRICE = 6;
/** Uma aposta de seis dezenas acerta a quina 1 vez em 154.518 e a quadra 1 vez em 2.332. */
export const ODDS_QUINA = 50_063_860 / 324, ODDS_QUADRA = 50_063_860 / 21_465;
/**
 * Mega da Virada: do rateio da arrecadação do concurso, 90% vão para a sena, 5% para a quina e 5% para a quadra.
 * `gross` é a parte da arrecadação que vira prêmio, antes do imposto. A sena e a quina pagam 30% de imposto de renda;
 * cada quadra fica na faixa isenta. Fontes e conferência com 2025 em docs/OPERACAO.md.
 */
const VIRADA = { sena: 0.9, quina: 0.05, quadra: 0.05, gross: 0.4168, net: 0.7 };
const isVirada = (date: string) => /-(12-31|01-01)$/.test(date);

/** `total` é o valor da faixa inteira, repartido entre os ganhadores. `each` é a média por aposta simples premiada. */
export interface Tier { total: number | null; each: number }
export interface PrizeView { estimated: number; quina: Tier | null; quadra: Tier | null; basis: 'virada' | 'rateio' | null; basisDraw: number | null; asOf: Date; via: string | null }
interface Row { number: number; date: string | null; estimated: string | null; accumulated: string | null; collected: string | null; quina_winners: number | null; quina_value: string | null; quadra_winners: number | null; quadra_value: string | null; as_of: Date; via: string | null }

/** São estimativas, então os totais saem com três algarismos significativos, e a média, de 5 em 5 no terceiro. */
const total = (v: number) => Number(v.toPrecision(3));
const each = (v: number) => { const step = 5 * 10 ** (Math.floor(Math.log10(v)) - 2); return Math.round(v / step) * step; };

/**
 * A média por aposta não depende de quantas pessoas apostam: o total de uma faixa e o número esperado de ganhadores crescem
 * juntos com a arrecadação. Por isso ela é preço × parte da arrecadação paga à faixa × 1/chance.
 */
export function estimatePayouts(date: string, own: { estimated: number | null; accumulated: number | null }, last: Row | null): Pick<PrizeView, 'quina' | 'quadra' | 'basis' | 'basisDraw'> {
  if (isVirada(date)) {
    // A CAIXA anuncia a sena já sem imposto e com o que os outros concursos guardaram. O resto são os 90% do rateio deste.
    const { estimated, accumulated } = own, pool = estimated !== null && accumulated !== null && estimated > accumulated ? (estimated - accumulated) / VIRADA.sena / VIRADA.net : null;
    const tier = (share: number, odds: number): Tier => ({ total: pool && total(pool * share), each: each(PRICE * VIRADA.gross * share * odds) });
    return { quina: tier(VIRADA.quina * VIRADA.net, ODDS_QUINA), quadra: tier(VIRADA.quadra, ODDS_QUADRA), basis: 'virada', basisDraw: null };
  }
  const tier = (winners: number | null, value: string | null, odds: number): Tier | null => (last && winners && Number(value) && Number(last.collected) ? { total: null, each: each((PRICE * winners * Number(value) * odds) / Number(last.collected)) } : null);
  const quina = last && tier(last.quina_winners, last.quina_value, ODDS_QUINA), quadra = last && tier(last.quadra_winners, last.quadra_value, ODDS_QUADRA);
  return { quina, quadra, ...(quina || quadra ? { basis: 'rateio', basisDraw: last!.number } : { basis: null, basisDraw: null }) };
}

export async function saveMoney(q: Queryable, rows: DrawMoney[], origin: 'caixa' | 'admin' | 'demo') {
  for (const m of rows) await q.query(
    `insert into gs.draw_money (number, estimated, accumulated, collected, quina_winners, quina_value, quadra_winners, quadra_value, source) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     on conflict (number) do update set estimated = coalesce($2, gs.draw_money.estimated), accumulated = coalesce($3, gs.draw_money.accumulated), collected = coalesce($4, gs.draw_money.collected),
       quina_winners = coalesce($5, gs.draw_money.quina_winners), quina_value = coalesce($6, gs.draw_money.quina_value), quadra_winners = coalesce($7, gs.draw_money.quadra_winners), quadra_value = coalesce($8, gs.draw_money.quadra_value),
       source = $9, via = null, as_of = now()`,
    [m.number, m.estimated ?? null, m.accumulated ?? null, m.collected ?? null, m.quinaWinners ?? null, m.quinaValue ?? null, m.quadraWinners ?? null, m.quadraValue ?? null, origin]);
}

/** Valores do próximo concurso; null enquanto a CAIXA não divulgar a estimativa para esse número. */
export async function prizeFor(draw: { number: number; date: string }): Promise<PrizeView | null> {
  const hidden = env.isProduction ? "and m.source <> 'demo'" : '';
  const rows = await (await db()).query<Row>(`select m.*, d.date from gs.draw_money m left join gs.draws d using (number) where number between $1 - 10 and $1 ${hidden} order by number desc`, [draw.number]);
  const own = rows.find((r) => r.number === draw.number), num = (v: string | null) => (v === null ? null : Number(v));
  if (!own || own.estimated === null) return null;
  // A Mega da Virada divide o rateio de outro jeito, então não serve de base para um concurso comum.
  const last = rows.find((r) => r.number < draw.number && Number(r.collected) && !isVirada(r.date ?? '')) ?? null;
  return { estimated: Number(own.estimated), asOf: own.as_of, via: own.via, ...estimatePayouts(draw.date, { estimated: num(own.estimated), accumulated: num(own.accumulated) }, last) };
}
