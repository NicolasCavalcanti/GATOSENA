export interface OfficialResult { number: number; date: string; numbers: number[] }
export interface NextDraw { number: number; date: string; scheduledAt?: Date }
export interface SourceData { results: OfficialResult[]; next: NextDraw | null }
export interface SourceAdapter {
  origin: 'caixa' | 'demo';
  /** knownLast: último concurso já gravado, para completar lacunas curtas. */
  fetch(knownLast: number | null): Promise<SourceData>;
}
