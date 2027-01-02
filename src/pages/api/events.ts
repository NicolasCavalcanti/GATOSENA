import { isbot } from 'isbot';
import { api, clientCountry, clientIp, jsonBody, requireOrigin } from '../../lib/http';
import { db } from '../../lib/db';
import { ApiError } from '../../lib/errors';
import { limitIp } from '../../lib/limits';
import { CLIENT_EVENTS, track, type ClientEvent } from '../../lib/metrics';
import { readSession } from '../../lib/session';

const DIMS = ['', 'story', 'portrait', 'nativo', 'link'];
/** Métricas opcionais: o navegador só chama esta rota depois do consentimento. Guarda apenas contagens diárias. */
export const POST = api(async (c) => {
  requireOrigin(c.request);
  if (c.cookies.get('gatosena_consent')?.value !== 'analytics') throw new ApiError('INVALID_REQUEST');
  await limitIp('events', clientIp(c), 120);
  const b = await jsonBody(c.request, ['event', 'dim', 'simulationId']);
  if (!CLIENT_EVENTS.includes(b.event as ClientEvent) || !DIMS.includes(b.dim as string)) throw new ApiError('INVALID_REQUEST');
  const done = new Response(null, { status: 204, headers: { 'cache-control': 'private, no-store' } });
  if (isbot(c.request.headers.get('user-agent') ?? '')) return done;
  if (b.event !== 'referral_landing') {
    // Cada evento conta uma vez por exposição do resultado, e só para a sessão titular.
    const session = await readSession(c.cookies);
    if (!session || typeof b.simulationId !== 'string' || !/^[0-9a-f-]{36}$/.test(b.simulationId)) throw new ApiError('INVALID_REQUEST');
    const fresh = await (await db()).query(
      `insert into gs.event_dedup (execution_id, event) select id, $3 from gs.executions where id = $1 and session_id = $2 on conflict do nothing returning event`,
      [b.simulationId, session, `${b.event}:${b.dim}`]);
    if (!fresh.length) return done;
  }
  await track(b.event as ClientEvent, b.dim as string);
  // Mostra se quem simula está no Brasil, já sem robôs e só com consentimento.
  const country = b.event === 'simulation_succeeded' && clientCountry(c);
  if (country) await track(country === 'BR' ? 'audience_brazil' : 'audience_abroad');
  return done;
});
