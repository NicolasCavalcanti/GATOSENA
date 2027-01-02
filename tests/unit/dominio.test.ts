import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cardSvg, FORMATS, renderCard, type CardFormat } from '../../src/lib/cards';
import type { Db } from '../../src/lib/db';
import { applySource, refreshSource } from '../../src/lib/draws';
import { env } from '../../src/lib/env';
import { activeEngine, publishEngine, verifyEngine } from '../../src/lib/engine/configs';
import { parseCaixa } from '../../src/lib/source/caixa';
import { applySupportEvent } from '../../src/lib/support';
import { login } from '../../src/lib/admin';
import { seal, unseal } from '../../src/lib/crypto';
import { ODDS } from '../../src/lib/seo';
import { editions, frequencies } from '../../src/lib/frequency';
import { spInstant } from '../../src/lib/time';
import { POST as admin } from '../../src/pages/api/admin/index';
import { POST as cron } from '../../src/pages/api/internal/cron';
import { POST as events } from '../../src/pages/api/events';
import { scryptSync } from 'node:crypto';
import { freshDb, hit, Jar, seedEngine } from './helpers';

const raw = { tipoJogo: 'MEGA_SENA', numero: 2950, dataApuracao: '26/12/2026', listaDezenas: ['04', '11', '23', '35', '47', '60'], numeroConcursoProximo: 2951, dataProximoConcurso: '31/12/2026' };
let d: Db;
beforeEach(async () => { d = await freshDb(); vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('fonte oficial', () => {
  test('normaliza e rejeita respostas incoerentes', () => {
    expect(parseCaixa(raw)).toMatchObject({ result: { number: 2950, date: '2026-12-26', numbers: [4, 11, 23, 35, 47, 60] }, next: { number: 2951, date: '2026-12-31' } });
    for (const bad of [{ listaDezenas: ['01', '01', '02', '03', '04', '05'] }, { listaDezenas: ['01'] }, { dataApuracao: '31/02/2026' }, { numeroConcursoProximo: 2953 }, { dataProximoConcurso: '01/12/2026' }, { tipoJogo: 'QUINA' }])
      expect(() => parseCaixa({ ...raw, ...bad })).toThrow();
    expect(parseCaixa({ ...raw, dataProximoConcurso: '' }).next).toBeNull();
  });
  test('grava, exige horário confirmado, e uma falha não apaga a base', async () => {
    vi.stubEnv('SOURCE_MODE', 'caixa'); const f = vi.fn(async () => Response.json(raw)); vi.stubGlobal('fetch', f);
    expect(await refreshSource()).toBe('updated'); expect(await refreshSource()).toBe('skipped'); expect(f).toHaveBeenCalledTimes(1);
    const [n] = await d.query('select * from gs.draws where number = 2951'); expect(n!.scheduled_at).toBeNull();
    await d.query(`update gs.source_state set last_attempt_at = now() - interval '2 hours'`);
    vi.stubGlobal('fetch', async () => new Response('', { status: 500 }));
    expect(await refreshSource()).toBe('failed'); expect(await d.query('select 1 from gs.draws')).toHaveLength(2);
    await d.query(`update gs.source_state set last_attempt_at = now() - interval '2 hours'`);
    vi.stubGlobal('fetch', async () => Response.json({ ...raw, listaDezenas: ['01', '02', '03', '04', '05', '06'] }));
    expect(await refreshSource()).toBe('failed');
    expect((await d.query('select numbers from gs.draws where number = 2950'))[0]!.numbers).toEqual([4, 11, 23, 35, 47, 60]);
    expect(await d.query(`select 1 from gs.audit_events where action = 'fonte_divergente'`)).toHaveLength(1);
  });
  test('data remarcada derruba o horário confirmado', async () => {
    const next = { number: 10, date: '2027-01-05' };
    await applySource(d, { results: [], next: { ...next, scheduledAt: spInstant('2027-01-05', '20:00') } }, 'admin', 'a');
    await applySource(d, { results: [], next }, 'caixa', 'f'); expect((await d.query('select * from gs.draws'))[0]!.scheduled_at).not.toBeNull();
    await applySource(d, { results: [], next: { number: 10, date: '2027-01-06' } }, 'caixa', 'f'); expect((await d.query('select * from gs.draws'))[0]!.scheduled_at).toBeNull();
  });
});

describe('proteções de produção', () => {
  test('dados fictícios são recusados', async () => {
    vi.stubEnv('APP_ENV', 'production'); vi.stubEnv('ENGINE_TEST_DOUBLE', 'true'); vi.stubEnv('SOURCE_MODE', 'demo');
    expect(env.testDouble).toBe(false); expect(() => env.sourceMode).toThrow(); expect(await activeEngine()).toBeNull();
    vi.stubEnv('APP_SECRET', 'curto'); expect(() => env.secret).toThrow();
  });
});

describe('motor', () => {
  test('homologa os quinze tamanhos e só publica depois disso', async () => {
    const e = await seedEngine(d); await d.query('update gs.engine_configs set published = false, verified_at = null, supported = $1', [[]]);
    await expect(d.tx((q) => publishEngine(q, e.id, 'a'))).rejects.toThrow(/homologue/);
    const m = await verifyEngine(e.id, { number: 1, date: '2027-01-01' }, 'a'); expect(m).toHaveLength(15); expect(m.every((x) => x.ok)).toBe(true);
    await d.tx((q) => publishEngine(q, e.id, 'a')); expect((await activeEngine())!.supported).toHaveLength(15);
  });
});

describe('cards', () => {
  const card = (n: number) => ({ draw: { number: 2951, date: '2026-12-31' }, numberCount: n, numbers: Array.from({ length: n }, (_, i) => 1 + i * 3) });
  test('todas as quantidades desenham todas as dezenas dentro da imagem', () => {
    for (let n = 6; n <= 20; n++) for (const f of Object.keys(FORMATS) as CardFormat[]) {
      const svg = cardSvg(card(n), f), c = [...svg.matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)" fill="#FFF8E5" stroke/g)].map((m) => m.slice(1).map(Number));
      expect(c, `${f} ${n}`).toHaveLength(n);
      for (const [x, y, r] of c) { expect(x! - r!).toBeGreaterThan(0); expect(x! + r!).toBeLessThan(FORMATS[f][0]); expect(y! + r!).toBeLessThan(FORMATS[f][1]); expect(r!).toBeGreaterThanOrEqual(f === 'preview' ? 32 : 50); }
      for (let i = 0; i < c.length; i++) for (let j = 0; j < i; j++) expect(Math.hypot(c[i]![0]! - c[j]![0]!, c[i]![1]! - c[j]![1]!)).toBeGreaterThan(c[i]![2]! * 2);
    }
  });
  test('prévia fica abaixo de 1 MB', () => { expect(renderCard(card(20), 'preview').length).toBeLessThan(1e6); });
});

describe('administração e rotinas', () => {
  test('exige a senha certa, conta ativa e limita tentativas', async () => {
    const salt = Buffer.alloc(16, 1);
    const hash = `scrypt$${salt.toString('base64url')}$${scryptSync('senha-bem-comprida', salt, 64, { N: 2 ** 15, r: 8, p: 1, maxmem: 2 ** 26 }).toString('base64url')}`;
    await d.query('insert into gs.admins (id, email, password_hash) values (gen_random_uuid(), $1, $2)', ['a@b.c', hash]);
    const jar = new Jar() as any, entrar = (senha: string, j = new Jar() as any) => login(j, '1', 'a@b.c', senha);
    expect(await entrar('errada')).toBe(false); expect(await entrar('')).toBe(false); expect(await login(new Jar() as any, '1', 'x@b.c', 'senha-bem-comprida')).toBe(false);
    await d.query('update gs.admins set active = false'); expect(await entrar('senha-bem-comprida')).toBe(false);
    await d.query('update gs.admins set active = true'); expect(await entrar('senha-bem-comprida', jar)).toBe(true);
    for (let i = 0; i < 4; i++) await entrar('errada'); await expect(entrar('senha-bem-comprida')).rejects.toThrow();
    const send = (f: Record<string, string>, j: Jar, origin?: string) => hit(admin, { method: 'POST', jar: j, origin, raw: new URLSearchParams(f).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    expect((await send({ acao: 'alterar_chave', chave: 'simulation_enabled', valor: 'false' }, new Jar())).res.headers.get('location')).toBe('/admin/entrar');
    expect((await send({ acao: 'alterar_chave', chave: 'simulation_enabled', valor: 'false' }, jar, 'https://mau.test')).status).toBe(403);
    await send({ acao: 'alterar_chave', chave: 'simulation_enabled', valor: 'false' }, jar);
    for (const chave of ['support_enabled', 'ads_enabled']) expect((await send({ acao: 'alterar_chave', chave, valor: 'true' }, jar)).res.headers.get('location')).toContain('erro=');
    const v = Object.fromEntries((await d.query('select key, value from gs.settings')).map((r) => [r.key, r.value]));
    expect(v).toEqual({ manual_confirmation_long: false, simulation_enabled: false, sharing_enabled: true, support_enabled: false, ads_enabled: false });
  });
  test('rotina periódica exige o segredo', async () => {
    vi.stubEnv('CRON_SECRET', 'abc');
    expect((await hit(cron, { method: 'POST' })).status).toBe(404); expect((await hit(cron, { method: 'POST', headers: { authorization: 'Bearer abc' } })).status).toBe(200);
  });
  test('cifra e decifra a credencial temporária', async () => {
    const v = 'credencial de teste', s = await seal(v);
    // Nenhuma parte do texto cifrado, depois de decodificada, mostra o valor original.
    expect(s.split('.').map((x) => Buffer.from(x, 'base64url').toString())).not.toContain(v); expect(await unseal(s)).toBe(v);
  });
});

describe('métricas', () => {
  const send = (o: any) => hit(events, { method: 'POST', body: { event: 'referral_landing', dim: '', simulationId: '' }, headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36' }, ...o });
  const count = async () => (await d.query(`select coalesce(sum(count),0)::int n from gs.metrics_daily`))[0]!.n;
  test('só conta com consentimento e ignora robôs de prévia', async () => {
    expect((await send({})).status).toBe(400); const jar = new Jar(); jar.set('gatosena_consent', 'analytics');
    await send({ jar, headers: { 'user-agent': 'facebookexternalhit/1.1' } }); await send({ jar, headers: { 'user-agent': 'WhatsApp/2.23' } }); expect(await count()).toBe(0);
    await send({ jar }); expect(await count()).toBe(1);
  });
});

test('apoio só é contado uma vez e o estorno prevalece', async () => {
  const e = { eventId: '1', paymentRef: 'p', status: 'confirmed' as const, amountCents: 500, currency: 'BRL' };
  await applySupportEvent('x', e); await applySupportEvent('x', e); await applySupportEvent('x', { ...e, eventId: '2', status: 'refunded' }); await applySupportEvent('x', { ...e, eventId: '3' });
  const r = await d.query('select status from gs.support_payments'); expect(r).toEqual([{ status: 'refunded' }]);
  expect((await d.query(`select count from gs.metrics_daily where event = 'support_confirmed'`))[0]!.count).toBe(1);
});
test('probabilidades conferem com a tabela oficial', () => {
  expect(Object.fromEntries(ODDS.map((o) => [o.n, o.oneIn]))).toMatchObject({ 6: 50063860, 7: 7151980, 8: 1787995, 9: 595998, 10: 238399, 15: 10003, 20: 1292 });
});
test('conta as dezenas sorteadas e separa as edições da Virada', async () => {
  expect(await frequencies()).toBeNull(); expect(await editions()).toEqual([]);
  const add = (n: number, date: string, numbers: number[], source = 'admin') => d.query(`insert into gs.draws (number, date, status, numbers, source, confirmed_at) values ($1,$2,'drawn',$3,$4,now())`, [n, date, numbers, source]);
  await add(1035, '2008-12-31', [1, 11, 26, 51, 59, 60]); await add(2810, '2024-12-31', [57, 1, 17, 19, 29, 50]); await add(2955, '2026-01-01', [9, 13, 21, 32, 33, 59]); await add(2956, '2026-01-03', [1, 2, 3, 4, 5, 6]);
  const f = (await frequencies())!; expect(f).toMatchObject({ draws: 4, last: { number: 2956, date: '2026-01-03' } }); expect(f.numbers).toHaveLength(60);
  expect(f.numbers[0]).toEqual({ n: 1, times: 3, last: 2956, absent: 0 }); expect(f.numbers[58]).toEqual({ n: 59, times: 2, last: 2955, absent: 1 }); expect(f.numbers[59]).toMatchObject({ times: 1, absent: 3 }); expect(f.numbers[6]).toEqual({ n: 7, times: 0, last: 0, absent: 4 });
  expect((await editions()).map((e) => [e.year, e.number, e.numbers[0]])).toEqual([[2025, 2955, '09'], [2024, 2810, '01']]);
});
