import { readFileSync } from 'node:fs';
import { beforeEach, expect, test } from 'vitest';
import { ACTIONS } from '../../src/lib/admin-actions';
import type { Db } from '../../src/lib/db';
import { estimatePayouts, prizeFor } from '../../src/lib/prizes';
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
  expect(p).toMatchObject({ estimated: 1_000_000_000, basis: 'virada', quina: { total: 44_500_000, each: 13_500 }, quadra: { total: 63_600_000, each: 290 } });
  // Colar de novo atualiza os valores e preserva o horário já confirmado.
  await send({ ...future, valorEstimadoProximoConcurso: 1_100_000_000 });
  expect((await prizeFor({ number: 3100, date: '2027-01-01' }))!.estimated).toBe(1_100_000_000);
  expect((await d.query('select scheduled_at from gs.draws where number = 3100'))[0]!.scheduled_at).not.toBeNull();
});
test('concurso comum estima pelo rateio anterior e omite o que a CAIXA não informou', async () => {
  await send(official); await send(later);
  const p = (await prizeFor({ number: 3101, date: '2099-01-05' }))!;
  expect(p).toMatchObject({ estimated: 3_500_000, basis: 'rateio', basisDraw: 3100, quina: { total: null, each: 27_000 }, quadra: { total: null, each: 585 } });
  expect(estimatePayouts('2099-01-05', { estimated: 1, accumulated: 1 }, null)).toMatchObject({ quina: null, quadra: null, basis: null });
  expect(await prizeFor({ number: 3102, date: '2099-01-08' })).toBeNull();
});
test('Mega da Virada reparte 90%, 5% e 5% do rateio, sem contar o que veio acumulado', () => {
  // Valores oficiais do concurso 2955. O acumulado é o que falta para a sena paga, com 43,79% dos R$ 3.052.431.720,00 arrecadados.
  const pool = 3_052_431_720 * 0.4379, sena = 1_091_357_286.52, p = estimatePayouts('2026-01-01', { estimated: sena, accumulated: sena - pool * 0.9 * 0.7 }, null);
  const paid = { quina: 3_921 * 11_931.42, quadra: 308_315 * 216.76 };
  expect(p.quina!.total! / paid.quina).toBeCloseTo(1, 2); expect(p.quadra!.total! / paid.quadra).toBeCloseTo(1, 2);
  // Sem o acumulado não dá para separar o rateio do concurso, então o total não aparece.
  expect(estimatePayouts('2099-12-31', { estimated: 1e9, accumulated: null }, null)).toMatchObject({ quina: { total: null, each: 13_500 }, quadra: { total: null, each: 290 } });
});
test('concurso comum depois da Virada usa o rateio do último concurso comum', async () => {
  await d.query(`insert into gs.draws (number, date, scheduled_at, status, numbers, source, confirmed_at) values (3099,'2026-12-15','2026-12-16T00:00Z','drawn','{28,30,33,43,51,57}','caixa',now()), (3100,'2027-01-01','2027-01-01T14:00Z','drawn','{1,2,3,4,5,6}','caixa',now())`);
  await d.query(`insert into gs.draw_money (number, estimated, collected, quina_winners, quina_value, quadra_winners, quadra_value, source) values (3099,null,35925480,18,58231.21,1883,795.2,'caixa'), (3100,1e9,3050000000,3291,13520,218000,291,'caixa'), (3101,3500000,null,null,null,null,null,'caixa')`);
  expect(await prizeFor({ number: 3101, date: '2099-01-05' })).toMatchObject({ basis: 'rateio', basisDraw: 3099, quina: { each: 27_000 }, quadra: { each: 585 } });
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
