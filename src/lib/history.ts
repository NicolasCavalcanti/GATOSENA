import { randomUUID } from 'node:crypto';
import { db, type Queryable } from './db';
import { normalizeNumbers } from './numbers';
import { audit } from './settings';
import { isIsoDate } from './time';

export const UNAVAILABLE = 'Histórico ainda indisponível para esta quantidade de dezenas.';
export const NOTICE = 'Estudo retrospectivo. Os resultados não equivalem a uma previsão realizada antes dos sorteios. O algoritmo dá preferência a combinações que acertaram mais neles, e por isso estes totais são altos. A chance no próximo sorteio não aumenta.';

/** Faixas apuradas: concursos com exatamente 4, 5 ou 6 dezenas coincidentes. */
const TIERS = [['four', 4], ['five', 5], ['six', 6]] as const;
export interface NumberCount { number: number; four: number; five: number; six: number }
export interface PastDraw { number: number; date: string; hits: number[] }

/** Concursos por quantidade de coincidências, de 0 a 6. Cada concurso entra uma única vez. */
export function matchDistribution(numbers: number[], results: { numbers: number[] }[]): number[] {
  const mine = new Set(numbers), d = [0, 0, 0, 0, 0, 0, 0];
  for (const r of results) d[r.numbers.filter((n) => mine.has(n)).length]!++;
  return d;
}
/**
 * Correspondência obrigatória: a soma dos contadores por dezena é 4, 5 ou 6 vezes o total de concursos da faixa,
 * e as sete faixas somam a amostra.
 */
export const isConsistent = (sampleSize: number, distribution: number[], numbers: NumberCount[]) =>
  distribution.reduce((a, b) => a + b, 0) === sampleSize && TIERS.every(([k, size]) => numbers.reduce((t, n) => t + n[k], 0) === distribution[size]! * size);

type Available = {
  status: 'available'; numberCount: number; unit: 'draws'; sampleSize: number; firstDraw: number; lastDraw: number; periodStart: string; periodEnd: string;
  updatedAt: string; evaluationType: 'retrospective'; exactMatches: { four: number; five: number; six: number }; numbers: NumberCount[]; draws: PastDraw[]; notice: string;
};
export type HistoryView = Available | { status: 'unavailable'; notice: string };

const views = new Map<string, Promise<HistoryView>>();
/**
 * Conferência da combinação emitida com todos os concursos da base que o motor usou para gerá-la. Números e base vêm do
 * mesmo registro, que é imutável, então os totais e os contadores por dezena não podem falar de combinações diferentes.
 */
export function combinationHistory(resultId: string): Promise<HistoryView> {
  let v = views.get(resultId);
  if (!v) {
    if (views.size >= 200) views.clear();
    v = computeHistory(resultId).catch((e) => {
      views.delete(resultId);
      console.error(JSON.stringify({ level: 'error', msg: 'history_failed', result: resultId, error: (e as Error).message }));
      return { status: 'unavailable' as const, notice: UNAVAILABLE };
    });
    views.set(resultId, v);
  }
  return v;
}
/** A conta em si, sem a memória. Exportada para os testes. */
export async function computeHistory(resultId: string): Promise<HistoryView> {
  const [r] = await (await db()).query(
    `with base as materialized (
       select r.numbers mine, s.created_at at, (x->>'number')::int number, (x->>'date')::date date,
              array(select v::int from jsonb_array_elements_text(x->'numbers') v where v::int = any(r.numbers) order by 1) hits
       from gs.numerical_results r join gs.data_snapshots s on s.id = r.snapshot_id, jsonb_array_elements(s.results) x
       where r.id = $1 and r.status = 'ready')
     select (select mine from base limit 1) mine, max(at) at, count(*)::int sample, min(number) first, max(number) last, min(date) start, max(date) "end",
            (select array_agg((select count(*)::int from base where cardinality(hits) = k) order by k) from generate_series(0, 6) k) distribution,
            coalesce(jsonb_agg(jsonb_build_object('number', number, 'date', date, 'hits', hits) order by number desc) filter (where cardinality(hits) >= 4), '[]') draws
     from base`, [resultId]);
  if (!r?.sample) return { status: 'unavailable', notice: UNAVAILABLE };
  const draws = r.draws as PastDraw[], distribution = r.distribution as number[];
  const times = (n: number, size: number) => draws.filter((d) => d.hits.length === size && d.hits.includes(n)).length;
  const numbers = (r.mine as number[]).map((n) => ({ number: n, four: times(n, 4), five: times(n, 5), six: times(n, 6) }));
  if (!isConsistent(r.sample, distribution, numbers)) throw new Error('totais e contadores por dezena não conferem');
  return {
    status: 'available', numberCount: numbers.length, unit: 'draws', sampleSize: r.sample, firstDraw: r.first, lastDraw: r.last, periodStart: r.start, periodEnd: r.end,
    updatedAt: (r.at as Date).toISOString(), evaluationType: 'retrospective',
    exactMatches: { four: distribution[4]!, five: distribution[5]!, six: distribution[6]! }, numbers, draws, notice: NOTICE,
  };
}

/*
 * Avaliação interna do algoritmo: um jogo por concurso passado, escolhido só com os sorteios anteriores. Mede a regra,
 * não a combinação exibida, e por isso só aparece na administração. Cada geração guarda qual avaliação estava vigente.
 */
export const EVALUATION_TYPES = ['pre_draw', 'retrospective', 'exploratory'] as const;
export type EvaluationType = (typeof EVALUATION_TYPES)[number];

export async function publishedHistoryId(q: Queryable, configId: string, count: number): Promise<string | null> {
  const [h] = await q.query('select id from gs.history_snapshots where published and engine_config_id = $1 and number_count = $2', [configId, count]);
  return h?.id ?? null;
}

export interface HistoryImport {
  engineVersion: string; numberCount: number; protocol: string; evaluationType: EvaluationType;
  draws: { number: number; selection: number[]; dataCutoff?: string }[];
}
/** Importa a base detalhada. As coincidências são sempre recalculadas contra os resultados oficiais gravados. */
export async function importHistory(q: Queryable, input: HistoryImport, actor: string): Promise<string> {
  const { engineVersion, numberCount, protocol, evaluationType, draws } = input ?? {};
  if (!EVALUATION_TYPES.includes(evaluationType)) throw new Error('tipo de avaliação inválido');
  if (!protocol || typeof protocol !== 'string') throw new Error('informe o protocolo de avaliação');
  if (!Number.isInteger(numberCount) || numberCount < 6 || numberCount > 20) throw new Error('quantidade de dezenas inválida');
  if (!Array.isArray(draws) || !draws.length) throw new Error('amostra vazia');
  if (new Set(draws.map((d) => d.number)).size !== draws.length) throw new Error('há mais de uma seleção para o mesmo concurso');
  const [cfg] = await q.query(`select id from gs.engine_configs where version = $1 and adapter <> 'test-double'`, [engineVersion]);
  if (!cfg) throw new Error('versão do motor não cadastrada');
  const official = new Map((await q.query(`select number, date, numbers from gs.draws where status = 'drawn' and source <> 'demo' and number = any($1)`, [draws.map((d) => d.number)])).map((r) => [r.number, r]));
  const counts = [0, 0, 0, 0, 0, 0, 0];
  const rows = draws.map((d) => {
    const o = official.get(d.number);
    if (!o) throw new Error(`concurso ${d.number} sem resultado oficial gravado`);
    const sel = normalizeNumbers(d.selection, numberCount);
    if (!sel) throw new Error(`seleção inválida no concurso ${d.number}`);
    if (d.dataCutoff !== undefined && !isIsoDate(d.dataCutoff)) throw new Error(`corte inválido no concurso ${d.number}`);
    if (evaluationType === 'pre_draw' && !(d.dataCutoff && d.dataCutoff < o.date)) throw new Error(`concurso ${d.number} não comprova corte anterior ao sorteio`);
    const matches = sel.filter((n) => o.numbers.includes(n)).length;
    counts[matches]!++;
    return { n: d.number, date: o.date as string, sel, off: o.numbers as number[], matches, cut: d.dataCutoff ?? null };
  });
  const dates = rows.map((r) => r.date).sort();
  const id = randomUUID();
  await q.query(
    `insert into gs.history_snapshots (id, engine_config_id, number_count, protocol, evaluation_type, period_start, period_end, sample_size, matches)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [id, cfg.id, numberCount, protocol, evaluationType, dates[0], dates.at(-1), rows.length, counts]);
  await q.query(
    `insert into gs.history_draws (history_id, draw_number, draw_date, selection, official, matches, data_cutoff)
     select $1, (r->>'n')::int, (r->>'date')::date, array(select jsonb_array_elements_text(r->'sel')::int), array(select jsonb_array_elements_text(r->'off')::int), (r->>'matches')::int, (r->>'cut')::date
     from jsonb_array_elements($2::jsonb) r`, [id, JSON.stringify(rows)]);
  await audit(q, actor, 'historico_importado', { target: id, detail: { engineVersion, numberCount, evaluationType, amostra: rows.length, faixas: counts } });
  return id;
}
export async function publishHistory(q: Queryable, id: string, actor: string) {
  const [h] = await q.query('select * from gs.history_snapshots where id = $1 for update', [id]);
  if (!h) throw new Error('histórico não encontrado');
  await q.query('update gs.history_snapshots set published = false where published and engine_config_id = $1 and number_count = $2', [h.engine_config_id, h.number_count]);
  await q.query('update gs.history_snapshots set published = true where id = $1', [id]);
  await audit(q, actor, 'historico_publicado', { target: id });
}
