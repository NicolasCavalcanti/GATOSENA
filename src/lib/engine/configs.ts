import { randomUUID } from 'node:crypto';
import { db, type Queryable } from '../db';
import { env } from '../env';
import { COUNTS, normalizeNumbers } from '../numbers';
import { audit } from '../settings';
import { snapshotBefore } from '../draws';
import { engineAdapter } from './index';

export interface EngineConfig {
  id: string; version: string; adapter: string; params: Record<string, unknown>;
  supported: number[]; published: boolean; verified_at: Date | null; verification: any;
}

/** Configuração publicada e executável neste ambiente; null quando não há motor. */
export async function activeEngine(): Promise<EngineConfig | null> {
  const d = await db();
  if (env.testDouble) {
    await d.query(
      `insert into gs.engine_configs (id, version, adapter, supported, verified_at, verification) values ($1,'double-de-teste','test-double',$2,now(),'{"ficticio":true}')
       on conflict (version) do nothing`, [randomUUID(), COUNTS]);
    return (await d.query<EngineConfig>(`select * from gs.engine_configs where version = 'double-de-teste'`))[0]!;
  }
  const [c] = await d.query<EngineConfig>(`select * from gs.engine_configs where published and adapter <> 'test-double'`);
  return c && engineAdapter(c.adapter) ? c : null;
}

/** Executa os quinze tamanhos duas vezes e registra a matriz de suporte. */
export async function verifyEngine(id: string, target: { number: number; date: string }, actor: string) {
  const d = await db();
  const [c] = await d.query<EngineConfig>('select * from gs.engine_configs where id = $1', [id]);
  const adapter = c && engineAdapter(c.adapter);
  if (!c || !adapter) throw new Error('motor não configurado neste ambiente');
  const data = await snapshotBefore(d, target.number);
  const run = async (numberCount: number) => {
    const t = Date.now();
    try {
      const input = { draw: target, numberCount, data: { snapshotId: data.id, lastDraw: data.lastDraw, results: data.results }, version: c.version, params: c.params };
      const a = normalizeNumbers((await adapter.generate(input, AbortSignal.timeout(25_000))).numbers, numberCount);
      const ms = Date.now() - t;
      const b = normalizeNumbers((await adapter.generate(input, AbortSignal.timeout(25_000))).numbers, numberCount);
      if (!a || !b) return { numberCount, ok: false, ms, error: 'saída inválida' };
      return { numberCount, ok: true, ms, repete: String(a) === String(b) };
    } catch (e) { return { numberCount, ok: false, ms: Date.now() - t, error: (e as Error).message.slice(0, 120) }; }
  };
  const matrix = await Promise.all(COUNTS.map(run));
  const supported = matrix.filter((m) => m.ok).map((m) => m.numberCount);
  await d.tx(async (q) => {
    await q.query('update gs.engine_configs set supported = $2, verification = $3, verified_at = $4 where id = $1',
      [id, supported, JSON.stringify({ alvo: target.number, base: data.lastDraw, matriz: matrix }), supported.length ? new Date() : c.published ? c.verified_at : null]);
    await audit(q, actor, 'motor_homologado', { target: c.version, detail: { supported } });
  });
  return matrix;
}

export async function publishEngine(q: Queryable, id: string, actor: string) {
  const [c] = await q.query<EngineConfig>('select * from gs.engine_configs where id = $1 for update', [id]);
  if (!c?.verified_at || !c.supported.length) throw new Error('homologue a configuração antes de publicar');
  if (c.adapter === 'test-double') throw new Error('o double de teste não pode ser publicado');
  await q.query('update gs.engine_configs set published = false where published');
  await q.query('update gs.engine_configs set published = true where id = $1', [id]);
  await audit(q, actor, 'motor_publicado', { target: c.version });
}
