import { db, type Queryable } from './db';
import { env } from './env';
import type { DrawMoney } from './source/types';

/** Preço da aposta simples, conferido em 30/12/2026. */
export const PRICE = 6;
/** Uma aposta de seis dezenas acerta a quina 1 vez em 154.518 e a quadra 1 vez em 2.332. */
export const ODDS_QUINA = 50_063_860 / 324, ODDS_QUADRA = 50_063_860 / 21_465;
/**
 * Mega da Virada: 5% do prêmio bruto para cada faixa, sobre 41,68% da arrecadação. A quina paga 30% de imposto de renda;
 * a quadra fica na faixa isenta. Fontes e conferência com 2025 em docs/OPERACAO.md.
 */
const VIRADA = { gross: 0.4168, share: 0.05, tax: 0.3 };
const isVirada = (date: string) => /-(12-31|01-01)$/.test(date);

export interface PrizeView { estimated: number | null; accumulated: number | null; quina: number | null; quadra: number | null; basis: 'virada' | 'rateio' | null; basisDraw: number | null; asOf: Date; via: string | null }
interface Row { number: number; estimated: string | null; accumulated: string | null; collected: string | null; quina_winners: number | null; quina_value: string | null; quadra_winners: number | null; quadra_value: string | null; as_of: Date; via: string | null }

/** Dois algarismos significativos: a conta é uma média, não uma promessa de valor. */
const round = (v: number) => Number(v.toPrecision(2));

/**
 * Pagamento médio por aposta simples premiada. O total de uma faixa e o número de ganhadores crescem com a arrecadação,
 * então a média é preço × parte da arrecadação paga à faixa × 1/chance, sem depender de quantas pessoas apostam.
 */
export function estimatePayouts(date: string, last: Row | null): Pick<PrizeView, 'quina' | 'quadra' | 'basis' | 'basisDraw'> {
  if (isVirada(date)) {
    const pool = VIRADA.gross * VIRADA.share;
    return { quina: round(PRICE * pool * (1 - VIRADA.tax) * ODDS_QUINA), quadra: round(PRICE * pool * ODDS_QUADRA), basis: 'virada', basisDraw: null };
  }
  const part = (n: number | null, v: string | null) => (last && n && Number(v) && Number(last.collected) ? (n * Number(v)) / Number(last.collected) : null);
  const quina = part(last?.quina_winners ?? null, last?.quina_value ?? null), quadra = part(last?.quadra_winners ?? null, last?.quadra_value ?? null);
  if (quina === null && quadra === null) return { quina: null, quadra: null, basis: null, basisDraw: null };
  return { quina: quina && round(PRICE * quina * ODDS_QUINA), quadra: quadra && round(PRICE * quadra * ODDS_QUADRA), basis: 'rateio', basisDraw: last!.number };
}

export async function saveMoney(q: Queryable, rows: DrawMoney[], origin: 'caixa' | 'admin' | 'demo') {
  for (const m of rows) await q.query(
    `insert into gs.draw_money (number, estimated, accumulated, collected, quina_winners, quina_value, quadra_winners, quadra_value, source) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     on conflict (number) do update set estimated = coalesce($2, gs.draw_money.estimated), accumulated = coalesce($3, gs.draw_money.accumulated), collected = coalesce($4, gs.draw_money.collected),
       quina_winners = coalesce($5, gs.draw_money.quina_winners), quina_value = coalesce($6, gs.draw_money.quina_value), quadra_winners = coalesce($7, gs.draw_money.quadra_winners), quadra_value = coalesce($8, gs.draw_money.quadra_value),
       source = $9, via = null, as_of = now()`,
    [m.number, m.estimated ?? null, m.accumulated ?? null, m.collected ?? null, m.quinaWinners ?? null, m.quinaValue ?? null, m.quadraWinners ?? null, m.quadraValue ?? null, origin]);
}

/** Valores do próximo concurso; null enquanto a CAIXA não os divulgar para esse número. */
export async function prizeFor(draw: { number: number; date: string }): Promise<PrizeView | null> {
  const hidden = env.isProduction ? "and source <> 'demo'" : '';
  const rows = await (await db()).query<Row>(`select * from gs.draw_money where number in ($1, $1 - 1) ${hidden}`, [draw.number]);
  const own = rows.find((r) => r.number === draw.number);
  if (!own || (own.estimated === null && own.accumulated === null)) return null;
  const num = (v: string | null) => (v === null ? null : Number(v));
  return { estimated: num(own.estimated), accumulated: num(own.accumulated), asOf: own.as_of, via: own.via, ...estimatePayouts(draw.date, rows.find((r) => r.number === draw.number - 1) ?? null) };
}
