import { env } from '../env';
import { normalizeNumbers } from '../numbers';
import { isIsoDate } from '../time';
import type { OfficialResult, SourceAdapter, SourceData } from './types';

const iso = (v: unknown) => {
  const m = typeof v === 'string' && v.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const d = m ? `${m[3]}-${m[2]}-${m[1]}` : null;
  return isIsoDate(d) ? d : null;
};

/** Valida e normaliza a resposta oficial. Qualquer incoerência rejeita a atualização inteira. */
export function parseCaixa(raw: any): { result: OfficialResult; next: SourceData['next'] } {
  const number = raw?.numero, date = iso(raw?.dataApuracao);
  const numbers = normalizeNumbers(Array.isArray(raw?.listaDezenas) ? raw.listaDezenas.map(Number) : null, 6);
  if (raw?.tipoJogo !== undefined && raw.tipoJogo !== 'MEGA_SENA') throw new Error('modalidade inesperada');
  if (!Number.isInteger(number) || number < 1 || !date || !numbers) throw new Error('resultado oficial inválido');
  const nextDate = iso(raw.dataProximoConcurso);
  let next: SourceData['next'] = null;
  if (nextDate) {
    const n = raw.numeroConcursoProximo ?? number + 1;
    if (n !== number + 1 || nextDate < date) throw new Error('próximo concurso incoerente');
    next = { number: n, date: nextDate };
  }
  return { result: { number, date, numbers }, next };
}

export const caixa: SourceAdapter = {
  origin: 'caixa',
  async fetch(knownLast) {
    const get = async (path = '') => {
      const r = await fetch(env.sourceUrl + path, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(6_000) });
      if (!r.ok) throw new Error(`fonte respondeu ${r.status}`);
      return parseCaixa(await r.json());
    };
    const last = await get();
    const results = [last.result];
    // Lacunas pequenas são completadas; bases longas entram pela importação administrativa.
    if (knownLast !== null) {
      for (let n = last.result.number - 1; n > knownLast && results.length < 4; n--) {
        const r = (await get(`/${n}`)).result;
        if (r.number !== n) throw new Error('concurso divergente');
        results.push(r);
      }
    }
    return { results, next: last.next };
  },
};
