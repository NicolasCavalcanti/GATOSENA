import { env } from '../env';
import { normalizeNumbers } from '../numbers';
import { isIsoDate } from '../time';
import type { DrawMoney, OfficialResult, SourceAdapter, SourceData } from './types';

const iso = (v: unknown) => {
  const m = typeof v === 'string' && v.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const d = m ? `${m[3]}-${m[2]}-${m[1]}` : null;
  return isIsoDate(d) ? d : null;
};

const amount = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 1e11 ? v : null);
/** Valores ausentes ou zerados ficam nulos: a tela omite o campo em vez de mostrar R$ 0. */
function parseMoney(raw: any, number: number, next: number | null): DrawMoney[] {
  const tier = (f: number) => (Array.isArray(raw.listaRateioPremio) ? raw.listaRateioPremio.find((x: any) => x?.faixa === f) : null);
  const people = (t: any) => (Number.isInteger(t?.numeroDeGanhadores) && t.numeroDeGanhadores >= 0 ? t.numeroDeGanhadores : null);
  const [quina, quadra] = [tier(2), tier(3)];
  return [
    { number, collected: amount(raw.valorArrecadado), quinaWinners: people(quina), quinaValue: amount(quina?.valorPremio), quadraWinners: people(quadra), quadraValue: amount(quadra?.valorPremio) },
    ...(next ? [{ number: next, estimated: amount(raw.valorEstimadoProximoConcurso), accumulated: amount(raw.valorAcumuladoProximoConcurso) }] : []),
  ];
}

/** Valida e normaliza a resposta oficial. Qualquer incoerência rejeita a atualização inteira. */
export function parseCaixa(raw: any): { result: OfficialResult; next: SourceData['next']; money: DrawMoney[] } {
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
  return { result: { number, date, numbers }, next, money: parseMoney(raw, number, next?.number ?? null) };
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
    const results = [last.result], money = [...last.money];
    // Lacunas pequenas são completadas; bases longas entram pela importação administrativa.
    if (knownLast !== null) {
      for (let n = last.result.number - 1; n > knownLast && results.length < 4; n--) {
        const r = await get(`/${n}`);
        if (r.result.number !== n) throw new Error('concurso divergente');
        results.push(r.result); money.push(r.money[0]!);
      }
    }
    return { results, next: last.next, money };
  },
};
