import { readFileSync } from 'node:fs';
import { beforeEach, expect, test } from 'vitest';
import { ACTIONS } from '../../src/lib/admin-actions';
import type { Db } from '../../src/lib/db';
import { estimatePayouts, prizeFor } from '../../src/lib/prizes';
import { pastDraws } from '../../src/lib/simulations';
import { freshDb } from './helpers';

let d: Db;
beforeEach(async () => { d = await freshDb(); });
const official = JSON.parse(readFileSync('motor/pacote/reference/caixa_latest_20261229.json', 'utf8'));
const send = (o: unknown, hora = '') => ACTIONS.importar_caixa!((n) => (({ json: JSON.stringify(o), hora }) as Record<string, string>)[n] ?? '', 'admin@teste');
const later = { ...official, numero: 3100, numeroConcursoProximo: 3101, dataApuracao: '16/12/2026', dataProximoConcurso: '05/01/2099', valorEstimadoProximoConcurso: 3_500_000, valorAcumuladoProximoConcurso: 0 };

test('resposta oficial colada grava resultado, próximo concurso e valores', async () => {
  const future = { ...official, dataProximoConcurso: '01/01/2099' };
  expect(await send(future, '11:00')).toBe('Concurso 3099 gravado. Próximo: 3100.');
  const [n] = await d.query('select * from gs.draws where number = 3100'); expect(n!.scheduled_at.toISOString()).toBe('2099-01-01T14:00:00.000Z');
  const p = (await prizeFor({ number: 3100, date: '2027-01-01' }))!;
  expect(p).toMatchObject({ estimated: 1_000_000_000, accumulated: 198_928_671.22, basis: 'virada', quina: 14_000, quadra: 290 });
  // Colar de novo atualiza os valores e preserva o horário já confirmado.
  await send({ ...future, valorEstimadoProximoConcurso: 1_100_000_000 });
  expect((await prizeFor({ number: 3100, date: '2027-01-01' }))!.estimated).toBe(1_100_000_000);
  expect((await d.query('select scheduled_at from gs.draws where number = 3100'))[0]!.scheduled_at).not.toBeNull();
});
test('concurso comum estima pelo rateio anterior e omite o que a CAIXA não informou', async () => {
  await send(official); await send(later);
  const p = (await prizeFor({ number: 3101, date: '2099-01-05' }))!;
  expect(p).toMatchObject({ estimated: 3_500_000, accumulated: null, basis: 'rateio', basisDraw: 3100, quina: 27_000, quadra: 580 });
  expect(estimatePayouts('2099-01-05', null)).toMatchObject({ quina: null, quadra: null, basis: null });
  expect(await prizeFor({ number: 3102, date: '2099-01-08' })).toBeNull();
});
test('resposta antiga, com lacuna ou inválida é recusada', async () => {
  await send(official); await send(later);
  await expect(send(official)).rejects.toThrow('antiga');
  await expect(send({ ...later, numero: 3105, numeroConcursoProximo: 3106 })).rejects.toThrow('Faltam resultados');
  await expect(send({ ...later, listaDezenas: ['1'] })).rejects.toThrow('inválido');
  await expect(send({ ...later, listaDezenas: ['01', '02', '03', '04', '05', '06'] })).rejects.toThrow('diverge');
});
test('tarefa agendada grava com origem e recusa dados incoerentes', async () => {
  await d.query(`insert into gs.draws (number, date, scheduled_at, status, numbers, source, confirmed_at) values (3099,'2026-12-15','2026-12-16T00:00Z','drawn','{28,30,33,43,51,57}','admin',now()), (3100, current_date - 1, now() - interval '20 hours', 'upcoming', null, 'admin', now())`);
  const iso = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  const [t] = await d.query('select date::text d from gs.draws where number = 3100');
  const ok = { numero: 3100, data: t!.d, dezenas: ['10', '2', '33', '41', '50', '60'], via: 'Jornal A e Jornal B', links: ['https://a.test', 'https://b.test'], proxima_data: iso(3), proxima_hora: '21:00', estimativa: 3_500_000, arrecadacao: 100, rateio: { quina_ganhadores: 2, quina_valor: 5 } };
  const run = async (o: object) => (await d.query('select gs.registrar_resultado($1) r', [JSON.stringify(o)]))[0]!.r;
  await expect(run({ ...ok, links: ['https://a.test'] })).rejects.toThrow('dois links');
  await expect(run({ ...ok, dezenas: [1, 1, 2, 3, 4, 5] })).rejects.toThrow('dezenas inválidas');
  await expect(run({ ...ok, numero: 3101 })).rejects.toThrow('esperado');
  await expect(run({ ...ok, data: iso(-9) })).rejects.toThrow('diverge');
  await expect(run({ ...ok, proxima_data: iso(60) })).rejects.toThrow('incoerente');
  expect(await run(ok)).toBe('concurso 3100 gravado: 2 10 33 41 50 60'); expect(await run(ok)).toContain('3100');
  await expect(run({ ...ok, dezenas: [1, 2, 3, 4, 5, 6] })).rejects.toThrow('diverge do resultado gravado');
  expect(await prizeFor({ number: 3101, date: iso(3) })).toMatchObject({ estimated: 3_500_000, via: 'Jornal A e Jornal B' });
});
test('conta cada dezena nos concursos em que a combinação fez quadra, quina ou sena', async () => {
  const add = (n: number, nums: number[]) => d.query(`insert into gs.draws (number, date, status, numbers, source, confirmed_at) values ($1,'2020-01-01','drawn',$2,'admin',now())`, [n, nums]);
  expect(await pastDraws([1, 2, 3, 4, 5, 6], 10)).toBeNull();
  await add(1, [1, 2, 3, 4, 50, 51]); await add(2, [1, 2, 3, 4, 5, 51]); await add(3, [1, 2, 3, 4, 5, 6]); await add(4, [1, 2, 3, 40, 50, 51]); await add(10, [1, 2, 3, 4, 5, 6]);
  const p = (await pastDraws([1, 2, 3, 4, 5, 6], 10))!;
  expect(p.sampleSize).toBe(4); expect(p.numbers[0]).toEqual({ number: 1, four: 1, five: 1, six: 1 }); expect(p.numbers[4]).toEqual({ number: 5, four: 0, five: 1, six: 1 }); expect(p.numbers[5]).toEqual({ number: 6, four: 0, five: 0, six: 1 });
});
