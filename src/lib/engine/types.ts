import type { OfficialResult } from '../source/types';
export interface EngineInput {
  draw: { number: number; date: string };
  numberCount: number;
  /** Somente resultados anteriores ao concurso alvo. */
  data: { snapshotId: string; lastDraw: number; results: OfficialResult[] };
  version: string;
  params: Record<string, unknown>;
}
export interface EngineOutput { numbers: number[]; seed?: string; predictionId?: string }
export interface EngineAdapter { generate(input: EngineInput, signal: AbortSignal): Promise<EngineOutput> }
