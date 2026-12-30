import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Ajv from 'ajv/dist/2020';
import formats from 'ajv-formats';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { parse } from 'yaml';
import { GET as upcoming } from '../../src/pages/api/v1/draws/upcoming';
import { POST as simulate } from '../../src/pages/api/v1/simulations/index';
import { GET as readSim } from '../../src/pages/api/v1/simulations/[id]/index';
import { GET as simCard } from '../../src/pages/api/v1/simulations/[id]/card';
import { POST as share } from '../../src/pages/api/v1/shares/index';
import { DELETE as revoke, GET as readShare } from '../../src/pages/api/v1/shares/[id]/index';
import { GET as shareCard } from '../../src/pages/api/v1/shares/[id]/card';
import { POST as events } from '../../src/pages/api/events';
import { ACTIONS } from '../../src/lib/admin-actions';
import type { Db } from '../../src/lib/db';
import { cleanup } from '../../src/lib/maintenance';
import { historyView, importHistory, publishHistory } from '../../src/lib/history';
import { sha256 } from '../../src/lib/crypto';
import { freshDb, hit, Jar, seedDraw, seedEngine } from './helpers';

const spec = parse(readFileSync('docs/GatoSena_Contrato_API_v1.yaml', 'utf8'));
const ajv = new (Ajv as any)({ strict: false, allErrors: true, discriminator: false }); (formats as any)(ajv);
ajv.addSchema({ $id: 'spec', components: spec.components });
const conforms = (name: string, v: unknown) => {
  const ok = ajv.validate({ $ref: `spec#/components/schemas/${name}` }, v);
  expect(ajv.errors ?? [], JSON.stringify(v)).toEqual([]); expect(ok).toBe(true);
};

let d: Db, jar: Jar, draw: Awaited<ReturnType<typeof seedDraw>>;
const open = async () => { const j = new Jar(); await hit(upcoming, { jar: j }); return j; };
let n = 0;
const sim = (o: any = {}) => hit(simulate, { method: 'POST', jar, headers: { 'idempotency-key': o.key ?? `k${n++}` }, body: { drawId: draw.id, numberCount: 6 }, ...o });
const mkShare = (id: string, j = jar, key = `s${n++}`) => hit(share, { method: 'POST', jar: j, headers: { 'idempotency-key': key }, body: { simulationId: id } });

beforeEach(async () => { d = await freshDb(); draw = await seedDraw(d); await seedEngine(d); jar = await open(); vi.spyOn(console, 'error').mockImplementation(() => {}); });

describe('concursos', () => {
  test('lista só concursos confirmados e segue o contrato', async () => {
    const r = await hit(upcoming, { jar });
    expect(r.status).toBe(200); conforms('UpcomingDraws', r.json);
    expect(r.json.draws[0].supportedNumberCounts).toHaveLength(15);
    expect(r.res.headers.get('cache-control')).toBe('private, no-store');
  });
  test('sem horário confirmado ou com confirmação vencida, responde 503', async () => {
    await d.query('update gs.draws set scheduled_at = null');
    let r = await hit(upcoming, { jar }); expect(r.json.error.code).toBe('SOURCE_UNAVAILABLE');
    await d.query(`update gs.draws set scheduled_at = now() + interval '1 day', confirmed_at = now() - interval '31 minutes'`);
    r = await hit(upcoming, { jar }); expect(r.status).toBe(503); conforms('Error', r.json);
  });
  test('perto do sorteio, a confirmação vale 5 minutos', async () => {
    await d.query(`update gs.draws set scheduled_at = now() + interval '1 hour', confirmed_at = now() - interval '6 minutes'`);
    expect((await sim()).json.error.code).toBe('SOURCE_UNAVAILABLE');
    await d.query(`update gs.draws set confirmed_at = now() - interval '4 minutes'`);
    expect((await sim()).status).toBe(201);
  });
  test('sem motor publicado, nada é gerado', async () => {
    await d.query('update gs.engine_configs set published = false');
    expect((await hit(upcoming, { jar })).json.error.code).toBe('ENGINE_UNAVAILABLE');
    expect((await sim()).json.error.code).toBe('ENGINE_UNAVAILABLE');
  });
});

describe('simulação', () => {
  test('gera os quinze tamanhos com números únicos em ordem', async () => {
    for (let c = 6; c <= 20; c++) {
      if (c % 9 === 6) jar = await open(); // respeita o limite por sessão
      const r = await sim({ body: { drawId: draw.id, numberCount: c } });
      expect(r.status).toBe(201); conforms('ReadySimulation', r.json);
      expect(r.json.numbers).toHaveLength(c);
      expect(r.json.numbers).toEqual([...new Set<number>(r.json.numbers)].sort((a, b) => a - b));
    }
  });
  test('não expõe semente, versão, parâmetros ou base', async () => {
    const raw = JSON.stringify((await sim()).json);
    for (const s of ['semente', 'seed', 'version', 'params', 'snapshot', 'v-']) expect(raw).not.toContain(s);
  });
  test('histórico ausente não vira número', async () => {
    expect((await sim()).json.history).toEqual({ status: 'unavailable', notice: 'Histórico ainda indisponível para esta quantidade de dezenas.' });
  });
  test('mesma chave reproduz; corpo diferente conflita', async () => {
    const a = await sim({ key: 'x' }), b = await sim({ key: 'x' });
    expect([a.status, b.status]).toEqual([201, 200]); expect(b.json).toEqual(a.json);
    const c = await sim({ key: 'x', body: { drawId: draw.id, numberCount: 7 } });
    expect(c.status).toBe(409); expect(c.json.error.code).toBe('IDEMPOTENCY_CONFLICT');
  });
  test('pedidos simultâneos executam o motor uma vez', async () => {
    const log = join(mkdtempSync(join(tmpdir(), 'gs-')), 'log'); await seedEngine(d, { registro: log });
    const other = await open();
    const rs = await Promise.all([sim({ key: 'a' }), sim({ key: 'a' }), sim({ key: 'b' }), sim({ jar: other })]);
    expect(rs.every((r) => [200, 201, 202].includes(r.status))).toBe(true);
    expect(rs[0]!.json.id).toBe(rs[1]!.json.id); expect(rs[0]!.json.id).not.toBe(rs[2]!.json.id);
    await vi.waitFor(async () => expect((await d.query(`select 1 from gs.executions where status = 'pending'`))).toHaveLength(0));
    expect(readFileSync(log, 'utf8').trim().split('\n')).toHaveLength(1);
  });
  test('motor lento responde 202 e fica pronto depois', async () => {
    await seedEngine(d, { modo: 'lento' });
    const r = await sim(); expect(r.status).toBe(202); conforms('PendingSimulation', r.json); expect(r.res.headers.get('retry-after')).toBe('2');
    expect((await mkShare(r.json.id)).json.error.code).toBe('SIMULATION_NOT_READY');
    await vi.waitFor(async () => { const g = await hit(readSim, { jar, params: { id: r.json.id } }); expect(g.json.status).toBe('ready'); conforms('Simulation', g.json); }, { timeout: 8000, interval: 200 });
  });
  test('trabalho que passa do prazo termina como falho', async () => {
    await seedEngine(d, { modo: 'lento' });
    const r = await sim(); await d.query(`update gs.numerical_results set deadline_at = now() - interval '1 second'`);
    const g = await hit(readSim, { jar, params: { id: r.json.id } });
    expect(g.json.error.code).toBe('GENERATION_TIMEOUT'); conforms('FailedSimulation', g.json);
    await new Promise((x) => setTimeout(x, 1200)); // a resposta atrasada do motor não muda o estado
    expect((await hit(readSim, { jar, params: { id: r.json.id } })).json.status).toBe('failed');
  });
  test.each(['falha', 'repetido', 'curto'])('saída ruim do motor (%s) vira 503, sem números substitutos', async (modo) => {
    const cfg = await seedEngine(d, { modo });
    const r = await sim({ key: 'f' }); expect(r.status).toBe(503); expect(r.json.error.code).toBe('ENGINE_UNAVAILABLE'); conforms('Error', r.json);
    expect((await sim({ key: 'f' })).status).toBe(503);
    await d.query(`update gs.engine_configs set params = '{}' where id = $1`, [cfg.id]);
    expect((await sim({ key: 'f' })).status).toBe(503); // mesma chave não refaz o trabalho
    expect((await sim({ key: 'g' })).status).toBe(201);
  });
  test('nova versão ou nova base cria outra chave e preserva o que já foi emitido', async () => {
    const a = await sim(); const { id } = a.json;
    await seedEngine(d); await sim();
    await d.query(`insert into gs.draws (number, date, status, numbers, source, confirmed_at) values (2999, current_date - 3, 'drawn', '{1,2,3,4,5,6}', 'admin', now())`);
    await sim();
    expect(await d.query('select 1 from gs.numerical_results')).toHaveLength(3);
    expect((await hit(readSim, { jar, params: { id } })).json.numbers).toEqual(a.json.numbers);
    await expect(d.query(`update gs.numerical_results set numbers = '{1,2,3,4,5,6}'`)).rejects.toThrow(/imutável/);
  });
  test('valida entrada, origem, tipo, sessão e concurso', async () => {
    const code = async (o: any) => { const r = await sim(o); conforms('Error', r.json); return [r.status, r.json.error.code]; };
    expect(await code({ origin: null })).toEqual([403, 'FORBIDDEN_ORIGIN']);
    expect(await code({ origin: 'https://outro.test' })).toEqual([403, 'FORBIDDEN_ORIGIN']);
    expect(await code({ headers: { 'content-type': 'text/plain', 'idempotency-key': 'z' } })).toEqual([415, 'UNSUPPORTED_MEDIA_TYPE']);
    expect(await code({ headers: {} })).toEqual([400, 'INVALID_REQUEST']);
    expect(await code({ raw: '{' })).toEqual([400, 'INVALID_REQUEST']);
    expect(await code({ body: { drawId: draw.id, numberCount: 6, numbers: [1, 2, 3, 4, 5, 6] } })).toEqual([400, 'INVALID_REQUEST']);
    for (const numberCount of [5, 21, 6.5, '6', null]) expect(await code({ body: { drawId: draw.id, numberCount } })).toEqual([422, 'INVALID_NUMBER_COUNT']);
    expect(await code({ jar: new Jar() })).toEqual([404, 'NOT_FOUND']);
    expect(await code({ body: { drawId: '3000-20200101', numberCount: 6 } })).toEqual([409, 'DRAW_CHANGED']);
    await seedEngine(d, {}, 'parcial', [6, 7]);
    expect(await code({ body: { drawId: draw.id, numberCount: 8 } })).toEqual([422, 'UNSUPPORTED_NUMBER_COUNT']);
    await d.query(`update gs.draws set scheduled_at = now() - interval '1 minute'`);
    expect(await code({})).toEqual([409, 'DRAW_CLOSED']);
  });
  test('limita criações por sessão com Retry-After', async () => {
    let r; for (let i = 0; i < 11; i++) r = await sim();
    expect(r!.status).toBe(429); expect(Number(r!.res.headers.get('retry-after'))).toBeGreaterThan(0);
  });
  test('outra sessão não lê nem baixa a execução', async () => {
    const { id } = (await sim()).json, other = await open();
    expect((await hit(readSim, { jar: other, params: { id } })).status).toBe(404);
    expect((await hit(simCard, { jar: other, params: { id }, path: '/?format=story' })).status).toBe(404);
    expect((await mkShare(id, other)).status).toBe(404);
  });
  test('execução expira em 24 horas', async () => {
    const { id } = (await sim()).json; await d.query(`update gs.executions set expires_at = now() - interval '1 second'`);
    expect((await hit(readSim, { jar, params: { id } })).status).toBe(410);
  });
});

describe('cards e links', () => {
  const size = async (r: Response) => { const b = Buffer.from(await r.arrayBuffer()); return [b.readUInt32BE(16), b.readUInt32BE(20), b.length] as const; };
  test('baixar card não cria link', async () => {
    const { id } = (await sim()).json;
    const s = await size((await hit(simCard, { jar, params: { id }, path: '/?format=story' })).res), p = await size((await hit(simCard, { jar, params: { id }, path: '/?format=portrait' })).res);
    expect(s.slice(0, 2)).toEqual([1080, 1920]); expect(p.slice(0, 2)).toEqual([1080, 1350]); expect(s[2]).toBeLessThan(3e6);
    expect((await hit(simCard, { jar, params: { id }, path: '/?format=preview' })).status).toBe(422);
    expect(await d.query('select 1 from gs.shares')).toHaveLength(0);
  });
  test('link preserva a combinação, não vaza credencial e pode ser revogado', async () => {
    const s = (await sim()).json, r = await mkShare(s.id, jar, 'q'); expect(r.status).toBe(201); conforms('CreatedShare', r.json);
    const { publicId, managementToken, url } = r.json;
    expect(url).toBe(`https://gatosena.test/s/${publicId}`); expect(url).not.toContain(managementToken);
    expect((await mkShare(s.id, jar, 'q')).json).toEqual(r.json);
    const same = await mkShare(s.id); expect(same.status).toBe(200); expect(same.json.managementToken).toBeUndefined();
    const g = await hit(readShare, { params: { id: publicId } }); conforms('PublicShare', g.json);
    expect(g.json.numbers).toEqual(s.numbers); expect(JSON.stringify(g.json)).not.toContain(managementToken);
    expect(g.res.headers.get('cache-control')).toBe('no-cache, must-revalidate');
    expect((await size((await hit(shareCard, { params: { id: publicId }, path: '/?format=preview' })).res)).slice(0, 2)).toEqual([1200, 630]);
    const [row] = await d.query('select token_hash from gs.shares'); expect(row!.token_hash).toBe(sha256(managementToken));
    expect((await hit(revoke, { method: 'DELETE', params: { id: publicId } })).status).toBe(401);
    expect((await hit(revoke, { method: 'DELETE', params: { id: publicId }, headers: { authorization: 'Bearer errado' } })).status).toBe(401);
    expect((await hit(revoke, { method: 'DELETE', params: { id: publicId }, headers: { authorization: `Bearer ${managementToken}` } })).status).toBe(204);
    expect((await hit(readShare, { params: { id: publicId } })).status).toBe(410);
    expect((await hit(shareCard, { params: { id: publicId }, path: '/?format=preview' })).status).toBe(410);
    expect(await d.query('select 1 from gs.card_cache where share_id is not null')).toHaveLength(0);
  });
  test('números iguais não dividem a gestão do link', async () => {
    const other = await open(), a = (await sim()).json, b = (await sim({ jar: other })).json; expect(a.numbers).toEqual(b.numbers);
    const x = (await mkShare(a.id)).json, y = (await mkShare(b.id, other)).json; expect(x.publicId).not.toBe(y.publicId);
    expect((await hit(revoke, { method: 'DELETE', params: { id: y.publicId }, headers: { authorization: `Bearer ${x.managementToken}` } })).status).toBe(401);
    expect((await hit(readShare, { params: { id: y.publicId } })).status).toBe(200);
  });
  test('informa concurso encerrado ou remarcado sem mudar o registro', async () => {
    const s = (await sim()).json, { publicId } = (await mkShare(s.id)).json;
    await d.query(`update gs.draws set date = date + 1, scheduled_at = scheduled_at + interval '1 day'`);
    let g = await hit(readShare, { params: { id: publicId } });
    expect(g.json.state).toBe('draw_rescheduled'); expect(g.json.draw).toEqual(s.draw); expect(g.json.notice).toContain('mudou para');
    await d.query(`update gs.draws set scheduled_at = now() - interval '1 minute'`);
    g = await hit(readShare, { params: { id: publicId } }); expect(g.json.state).toBe('draw_closed'); expect(g.json.numbers).toEqual(s.numbers);
  });
  test('link sobrevive à limpeza da execução e expira 180 dias depois do concurso', async () => {
    const s = (await sim()).json, r = (await mkShare(s.id)).json;
    expect((+new Date(r.expiresAt) - +new Date(`${draw.date}T00:00:00-03:00`)) / 86_400_000).toBe(181);
    await d.query(`update gs.executions set expires_at = now()`); await cleanup();
    expect(await d.query('select 1 from gs.executions')).toHaveLength(0);
    expect((await hit(readShare, { params: { id: r.publicId } })).json.numbers).toEqual(s.numbers);
    await d.query('update gs.shares set expires_at = now()'); expect((await hit(readShare, { params: { id: r.publicId } })).status).toBe(410);
  });
  test('resultado invalidado não é trocado em silêncio', async () => {
    const s = (await sim()).json, r = (await mkShare(s.id)).json; const [x] = await d.query('select id from gs.numerical_results');
    await ACTIONS.invalidar_resultado!((k) => ({ id: x!.id, motivo: 'teste' })[k] ?? '', 'admin');
    expect((await hit(readShare, { params: { id: r.publicId } })).status).toBe(410);
    expect((await sim()).json.error.code).toBe('ENGINE_UNAVAILABLE');
  });
});

describe('histórico', () => {
  const setup = async () => {
    const cfg = await seedEngine(d);
    for (let i = 1; i <= 4; i++) await d.query(`insert into gs.draws (number, date, status, numbers, source, confirmed_at) values ($1, $2, 'drawn', '{1,2,3,4,5,6}', 'admin', now())`, [i, `2026-01-0${i}`]);
    return cfg;
  };
  const rows = [[1, 2, 3, 4, 5, 6], [1, 2, 3, 4, 5, 60], [1, 2, 3, 4, 59, 60], [55, 56, 57, 58, 59, 60]].map((selection, i) => ({ number: i + 1, selection, dataCutoff: `2025-12-3${i % 2}` }));
  test('recalcula coincidências, soma a amostra, preserva zeros e congela na execução', async () => {
    const cfg = await setup(), base = { engineVersion: cfg.version, numberCount: 6, protocol: 'p1', evaluationType: 'pre_draw' as const };
    const id = await importHistory(d, { ...base, draws: rows }, 't');
    expect((await d.query('select matches from gs.history_snapshots'))[0]!.matches).toEqual([1, 0, 0, 0, 1, 1, 1]);
    expect((await sim()).json.history.status).toBe('unavailable');
    await publishHistory(d, id, 't');
    const a = (await sim()).json; conforms('ReadySimulation', a); expect(a.history).toMatchObject({ sampleSize: 4, exactMatches: { four: 1, five: 1, six: 1 } });
    // As contagens por dezena saem dos mesmos jogos do resumo.
    const all = (await historyView(id, Array.from({ length: 60 }, (_, i) => i + 1))) as any, sum = (k: string) => all.numbers.reduce((t: number, x: any) => t + x[k], 0);
    expect([sum('four'), sum('five'), sum('six')]).toEqual([4, 5, 6]);
    expect(all.numbers[4]).toEqual({ number: 5, four: 0, five: 1, six: 1 }); expect(all.bestDraws.map((g: any) => g.hits)).toEqual([[1, 2, 3, 4, 5, 6], [1, 2, 3, 4, 5]]);
    expect(a.history.numbers.map((x: any) => x.number)).toEqual(a.numbers);
    await publishHistory(d, await importHistory(d, { ...base, draws: rows.slice(3) }, 't'), 't');
    expect((await sim()).json.history.exactMatches).toEqual({ four: 0, five: 0, six: 0 });
    expect((await hit(readSim, { jar, params: { id: a.id } })).json.history).toEqual(a.history);
    expect((await sim({ body: { drawId: draw.id, numberCount: 7 } })).json.history.status).toBe('unavailable');
  });
  test('recusa corte posterior, concurso repetido e concurso sem resultado oficial', async () => {
    const cfg = await setup(), base = { engineVersion: cfg.version, numberCount: 6, protocol: 'p', evaluationType: 'pre_draw' as const };
    await expect(importHistory(d, { ...base, draws: [{ ...rows[0]!, dataCutoff: '2026-01-01' }] }, 't')).rejects.toThrow(/corte anterior/);
    await expect(importHistory(d, { ...base, draws: [rows[0]!, rows[0]!] }, 't')).rejects.toThrow(/mais de uma/);
    await expect(importHistory(d, { ...base, draws: [{ ...rows[0]!, number: 99 }] }, 't')).rejects.toThrow(/sem resultado oficial/);
  });
});

test('conta resultados vistos no Brasil e no exterior uma vez, com consentimento', async () => {
  const see = async (code: string | undefined, consent = true) => {
    const id = (await sim()).json.id; if (consent) jar.set('gatosena_consent', 'metricas'); else jar.delete('gatosena_consent');
    const go = () => hit(events, { method: 'POST', jar, body: { event: 'simulation_succeeded', dim: '', simulationId: id }, locals: code ? { netlify: { context: { geo: { country: { code } } } } } : {},
      headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36' } });
    await go(); await go();
  };
  await see('BR', false); await see('BR'); await see('BR'); await see('US'); await see(undefined);
  expect(await d.query(`select event, count::int n from gs.metrics_daily where event like 'audience_%' order by event`)).toEqual([{ event: 'audience_abroad', n: 1 }, { event: 'audience_brazil', n: 2 }]);
});
