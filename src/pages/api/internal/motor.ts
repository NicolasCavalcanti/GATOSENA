import type { APIRoute } from 'astro';
import { safeEqual } from '../../../lib/crypto';
import { db } from '../../../lib/db';
import { bootstrapResults, engineTask, recordPredictions, recordRun, recordScores } from '../../../lib/engine/predictions';
import { env } from '../../../lib/env';
import { importHistory } from '../../../lib/history';
import { ApiError } from '../../../lib/errors';
import { errorResponse, json } from '../../../lib/http';

const allowed = (r: Request) => {
  const t = r.headers.get('authorization')?.replace(/^Bearer /, '');
  return !!env.motorToken && !!t && safeEqual(t, env.motorToken);
};
const deny = () => errorResponse(new ApiError('NOT_FOUND'), 'motor');

/** Canal do processo do motor: entrega a tarefa atual e recebe previsões, acertos e o relato da rodada. */
export const GET: APIRoute = async ({ request }) => (allowed(request) ? json(await engineTask()) : deny());
export const POST: APIRoute = async ({ request }) => {
  if (!allowed(request)) return deny();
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
