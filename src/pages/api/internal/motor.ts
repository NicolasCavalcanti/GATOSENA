import type { APIRoute } from 'astro';
import { safeEqual, sha256 } from '../../../lib/crypto';
import { db } from '../../../lib/db';
import { bootstrapResults, engineTask, recordPredictions, recordRun, recordScores } from '../../../lib/engine/predictions';
import { env } from '../../../lib/env';
import { importHistory } from '../../../lib/history';
import { ApiError } from '../../../lib/errors';
import { api, errorResponse, json } from '../../../lib/http';

/** Vale o MOTOR_TOKEN da hospedagem ou uma credencial temporária, gravada no banco só como hash. Ela evita publicar o site quando o token se perde. */
const allowed = async (r: Request) => {
  const t = r.headers.get('authorization')?.replace(/^Bearer /, '');
  if (!t) return false;
  if (env.motorToken && safeEqual(t, env.motorToken)) return true;
  return (await (await db()).query(
    `select 1 from gs.settings where key = 'motor_token' and value->>'sha256' = $1 and (value->>'expiresAt')::timestamptz > now()`, [sha256(t)])).length > 0;
};
const deny = () => errorResponse(new ApiError('NOT_FOUND'), 'motor');

/** Canal do processo do motor: entrega a tarefa atual e recebe previsões, acertos e o relato da rodada. */
export const GET = api(async ({ request }) => ((await allowed(request)) ? json(await engineTask()) : deny()));
export const POST: APIRoute = async ({ request }) => {
  if (!(await allowed(request).catch(() => false))) return deny();
  try {
    const raw = await request.text();
    if (raw.length > 5_000_000) throw new Error('lote grande demais');
    const b = JSON.parse(raw);
    if (b.kind === 'predictions') return json(await recordPredictions(b));
    if (b.kind === 'scores') return json(await recordScores(b.items));
    if (b.kind === 'run') { await recordRun(b); return json({ saved: 1 }); }
    if (b.kind === 'bootstrap') return json(await bootstrapResults(b.results));
    if (b.kind === 'evaluation') {
      return json(await (await db()).tx(async (q) => {
        const id = await importHistory(q, b.input, 'motor');
        return (await q.query('select id, matches from gs.history_snapshots where id = $1', [id]))[0]!;
      }));
    }
    throw new Error('tipo desconhecido');
  } catch (e) {
    console.error(JSON.stringify({ level: 'error', msg: 'motor_refused', error: (e as Error).message }));
    return json({ error: (e as Error).message.slice(0, 200) }, 422);
  }
};
