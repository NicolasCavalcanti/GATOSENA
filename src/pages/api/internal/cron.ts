import type { APIRoute } from 'astro';
import { safeEqual } from '../../../lib/crypto';
import { refreshSource } from '../../../lib/draws';
import { env } from '../../../lib/env';
import { errorResponse, json } from '../../../lib/http';
import { ApiError } from '../../../lib/errors';
import { cleanup } from '../../../lib/maintenance';

/** Rotina periódica (a cada 5 min): atualiza a fonte quando devido e aplica a retenção. */
export const POST: APIRoute = async ({ request }) => {
  const t = request.headers.get('authorization')?.replace(/^Bearer /, '');
  if (!env.cronSecret || !t || !safeEqual(t, env.cronSecret)) return errorResponse(new ApiError('NOT_FOUND'), 'cron');
  return json({ fonte: await refreshSource(), retencao: await cleanup() });
};
