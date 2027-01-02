import { db } from './db';
import { env } from './env';
import { pad } from './numbers';

const real = () => (env.isProduction ? "and source <> 'demo'" : '');

export interface Frequency { n: number; times: number; last: number; absent: number }
export interface Frequencies { draws: number; last: { number: number; date: string }; numbers: Frequency[] }

/** Quantas vezes cada dezena saiu nos concursos gravados. Nulo enquanto não houver resultados. */
export async function frequencies(): Promise<Frequencies | null> {
  const d = await db();
  const [last] = await d.query<{ number: number; date: string }>(`select number, date from gs.draws where status = 'drawn' ${real()} order by number desc limit 1`);
  if (!last) return null;
  const [t] = await d.query<{ n: number }>(`select count(*)::int n from gs.draws where status = 'drawn' ${real()}`);
  const rows = await d.query<{ n: number; times: number; last: number; absent: number }>(
    `select g.n, count(x.number)::int times, coalesce(max(x.number), 0)::int last,
       (select count(*)::int from gs.draws y where y.status = 'drawn' ${real()} and y.number > coalesce(max(x.number), 0)) absent
     from generate_series(1, 60) g(n) left join gs.draws x on x.status = 'drawn' ${real()} and g.n = any(x.numbers)
     group by g.n order by g.n`);
  return { draws: t!.n, last, numbers: rows };
}

export interface Edition { year: number; number: number; date: string; numbers: string[] }
/** Resultados da Mega da Virada desde a primeira edição, em 2009. O sorteio de 1º de janeiro pertence ao ano anterior. */
export async function editions(): Promise<Edition[]> {
  const rows = await (await db()).query<{ number: number; date: string; numbers: number[] }>(
    `select number, date, numbers from gs.draws where status = 'drawn' ${real()} and date >= '2009-12-31' and to_char(date, 'MM-DD') in ('12-31', '01-01') order by number desc`);
  return rows.map((r) => ({ year: Number(r.date.slice(0, 4)) - (r.date.endsWith('-01-01') ? 1 : 0), number: r.number, date: r.date, numbers: [...r.numbers].sort((a, b) => a - b).map(pad) }));
}
