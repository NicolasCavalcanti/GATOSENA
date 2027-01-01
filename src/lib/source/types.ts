export interface OfficialResult { number: number; date: string; numbers: number[] }
export interface NextDraw { number: number; date: string; scheduledAt?: Date }
/** Valores divulgados: estimativa e acumulado valem para o concurso futuro; arrecadação e rateio, para o sorteado. */
export interface DrawMoney { number: number; estimated?: number | null; accumulated?: number | null; collected?: number | null; quinaWinners?: number | null; quinaValue?: number | null; quadraWinners?: number | null; quadraValue?: number | null }
export interface SourceData { results: OfficialResult[]; next: NextDraw | null; money?: DrawMoney[] }
export interface SourceAdapter {
  origin: 'caixa' | 'demo';
  /** knownLast: último concurso já gravado, para completar lacunas curtas. */
  fetch(knownLast: number | null): Promise<SourceData>;
}
