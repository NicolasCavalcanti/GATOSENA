import { api, clientIp, json } from '../../../../lib/http';
import { drawId, upcomingDraws } from '../../../../lib/draws';
import { activeEngine } from '../../../../lib/engine/configs';
import { ApiError } from '../../../../lib/errors';
import { limitIp } from '../../../../lib/limits';
import { ensureSession } from '../../../../lib/session';
import { TZ } from '../../../../lib/time';

export const GET = api(async (c) => {
  await limitIp('draws', clientIp(c), 120);
  await ensureSession(c.cookies);
  const [rows, engine] = [await upcomingDraws(), await activeEngine()];
  if (!rows.length) throw new ApiError('SOURCE_UNAVAILABLE');
  if (!engine?.supported.length) throw new ApiError('ENGINE_UNAVAILABLE');
  return json({
    timezone: TZ,
    updatedAt: new Date(Math.min(...rows.map((r) => +r.confirmed_at))).toISOString(),
    draws: rows.map((r) => ({ id: drawId(r), number: r.number, date: r.date, scheduledAt: r.scheduled_at!.toISOString(), status: 'upcoming', supportedNumberCounts: engine.supported })),
  });
});
