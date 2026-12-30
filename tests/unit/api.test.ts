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
import { computeHistory, importHistory, isConsistent, publishHistory } from '../../src/lib/history';
import { sha256 } from '../../src/lib/crypto';
import { freshDb, hit, Jar, officialDraws, seedDraw, seedEngine, seedResults } from './helpers';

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

describe('resultados históricos da combinação', () => {
  /** Confere RN03: quatro, cinco ou seis dezenas marcadas para cada concurso da faixa. */
  const rules = (h: any) => {
    for (const [k, size] of [['four', 4], ['five', 5], ['six', 6]] as const) {
      const marks = h.numbers.map((x: any) => x[k]), total = h.exactMatches[k];
      expect(marks.reduce((a: number, b: number) => a + b, 0)).toBe(total * size);
      expect(h.draws.filter((g: any) => g.hits.length === size)).toHaveLength(total);
      if (total) expect(marks.filter(Boolean).length).toBeGreaterThanOrEqual(size); else expect(marks.every((x: number) => x === 0)).toBe(true);
    }
  };
  const day = (i: number) => `2026-01-${String(i).padStart(2, '0')}`;
  test('sete dezenas com cinco quadras e uma quina: cada concurso conta uma vez, na faixa exata', async () => {
    // O motor de teste devolve 48, 50, 52, 54, 56, 58 e 60.
    await seedResults(d, [[48, 50, 52, 54, 1, 2], [48, 50, 52, 56, 1, 2], [48, 50, 54, 58, 3, 4], [48, 52, 54, 60, 5, 6], [50, 52, 56, 60, 7, 8], [48, 50, 52, 54, 56, 9], [1, 2, 3, 4, 5, 6], [48, 50, 52, 1, 2, 3]]
      .map((n, i) => ({ number: i + 1, date: day(i + 1), numbers: n.sort((a, b) => a - b) })));
    const a = (await sim({ body: { drawId: draw.id, numberCount: 7 } })).json; conforms('ReadySimulation', a); rules(a.history);
    expect(a.history).toMatchObject({ numberCount: 7, sampleSize: 8, firstDraw: 1, lastDraw: 8, periodStart: day(1), periodEnd: day(8), exactMatches: { four: 5, five: 1, six: 0 } });
    expect(a.history.numbers.map((x: any) => x.number)).toEqual(a.numbers);
    expect(a.history.numbers.map((x: any) => [x.four, x.five, x.six])).toEqual([[4, 1, 0], [4, 1, 0], [4, 1, 0], [3, 1, 0], [2, 1, 0], [1, 0, 0], [2, 0, 0]]);
    expect(a.history.draws[0]).toEqual({ number: 6, date: day(6), hits: [48, 50, 52, 54, 56] });
  });
  test('nos 3.099 concursos oficiais, de 6 a 20 dezenas, tudo confere com uma conta independente', async () => {
    const all = officialDraws(); await seedResults(d, all); const target = await seedDraw(d, 3100);
    for (let c = 6; c <= 20; c++) {
      if (c % 9 === 6) jar = await open();
      const r = (await sim({ body: { drawId: target.id, numberCount: c } })).json, h = r.history; conforms('ReadySimulation', r); rules(h);
      const hits = all.map((x) => ({ ...x, hits: x.numbers.filter((n) => r.numbers.includes(n)) })), of = (size: number) => hits.filter((x) => x.hits.length === size);
      expect([h.sampleSize, h.periodStart, h.periodEnd]).toEqual([3099, all[0]!.date, all.at(-1)!.date]);
      expect(h.exactMatches).toEqual({ four: of(4).length, five: of(5).length, six: of(6).length });
      expect(h.numbers).toEqual(r.numbers.map((n: number) => ({ number: n, four: of(4).filter((x) => x.hits.includes(n)).length, five: of(5).filter((x) => x.hits.includes(n)).length, six: of(6).filter((x) => x.hits.includes(n)).length })));
      expect(h.draws).toEqual(hits.filter((x) => x.hits.length >= 4).reverse().map((x) => ({ number: x.number, date: x.date, hits: x.hits })));
    }
  });
  test('sem coincidências, todos os contadores são zero; resultado novo não muda o que já foi emitido', async () => {
    await seedResults(d, [{ number: 1, date: day(1), numbers: [1, 2, 3, 4, 5, 6] }]);
    const a = (await sim()).json; rules(a.history); expect(a.history.exactMatches).toEqual({ four: 0, five: 0, six: 0 }); expect(a.history.draws).toEqual([]);
    await seedResults(d, [{ number: 2, date: day(2), numbers: [50, 52, 54, 56, 58, 60] }]);
    const [e] = await d.query('select result_id from gs.executions where id = $1', [a.id]);
    expect(await computeHistory(e!.result_id)).toEqual(a.history); expect((await hit(readSim, { jar, params: { id: a.id } })).json.history).toEqual(a.history);
    const b = (await sim()).json.history; rules(b); expect([b.sampleSize, b.exactMatches.six, b.numbers.every((x: any) => x.six === 1)]).toEqual([2, 1, true]);
  });
  test('somas que não fecham são recusadas', () => {
    const n = [1, 2, 3, 4, 5, 6].map((number) => ({ number, four: number < 5 ? 1 : 0, five: 0, six: 0 }));
    expect(isConsistent(3, [2, 0, 0, 0, 1, 0, 0], n)).toBe(true);
    expect(isConsistent(3, [1, 0, 0, 0, 2, 0, 0], n)).toBe(false); // dois concursos na faixa, dezenas de um só
    expect(isConsistent(3, [1, 0, 0, 0, 1, 1, 0], n)).toBe(false); // quina sem cinco dezenas marcadas
    expect(isConsistent(4, [2, 0, 0, 0, 1, 0, 0], n)).toBe(false); // concurso fora das faixas
  });
});

describe('avaliação interna do algoritmo', () => {
  const setup = async () => {
    const cfg = await seedEngine(d);
    for (let i = 1; i <= 4; i++) await d.query(`insert into gs.draws (number, date, status, numbers, source, confirmed_at) values ($1, $2, 'drawn', '{1,2,3,4,5,6}', 'admin', now())`, [i, `2026-01-0${i}`]);
    return cfg;
  };
  const rows = [[1, 2, 3, 4, 5, 6], [1, 2, 3, 4, 5, 60], [1, 2, 3, 4, 59, 60], [55, 56, 57, 58, 59, 60]].map((selection, i) => ({ number: i + 1, selection, dataCutoff: `2025-12-3${i % 2}` }));
  test('recalcula coincidências e fica ligada à geração, sem aparecer na resposta pública', async () => {
    const cfg = await setup(), base = { engineVersion: cfg.version, numberCount: 6, protocol: 'p1', evaluationType: 'pre_draw' as const };
    const id = await importHistory(d, { ...base, draws: rows }, 't');
    expect((await d.query('select matches from gs.history_snapshots'))[0]!.matches).toEqual([1, 0, 0, 0, 1, 1, 1]);
    await publishHistory(d, id, 't');
    const a = (await sim()).json; expect((await d.query('select history_id from gs.executions where id = $1', [a.id]))[0]!.history_id).toBe(id);
    // A avaliação tem quadra, quina e sena; a combinação exibida, nenhuma.
    expect(a.history).toMatchObject({ sampleSize: 4, exactMatches: { four: 0, five: 0, six: 0 } });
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
    const id = (await sim()).json.id; if (consent) jar.set('gatosena_consent', 'analytics'); else jar.delete('gatosena_consent');
    const go = () => hit(events, { method: 'POST', jar, body: { event: 'simulation_succeeded', dim: '', simulationId: id }, locals: code ? { netlify: { context: { geo: { country: { code } } } } } : {},
      headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36' } });
    await go(); await go();
  };
  await see('BR', false); await see('BR'); await see('BR'); await see('US'); await see(undefined);
  expect(await d.query(`select event, count::int n from gs.metrics_daily where event like 'audience_%' order by event`)).toEqual([{ event: 'audience_abroad', n: 1 }, { event: 'audience_brazil', n: 2 }]);
});
