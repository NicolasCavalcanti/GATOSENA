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
