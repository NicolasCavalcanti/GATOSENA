export const COUNTS = Array.from({ length: 15 }, (_, i) => i + 6);
export const pad = (n: number) => String(n).padStart(2, '0');

/** Valida um conjunto de dezenas e o devolve em ordem crescente; null quando inválido. */
export function normalizeNumbers(v: unknown, size: number): number[] | null {
  if (!Array.isArray(v) || v.length !== size) return null;
  if (!v.every((n) => Number.isInteger(n) && n >= 1 && n <= 60)) return null;
  const s = [...new Set(v as number[])].sort((a, b) => a - b);
  return s.length === size ? s : null;
}
