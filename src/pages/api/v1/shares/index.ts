import { api, clientIp, idempotencyKey, json, jsonBody, requireOrigin, requireSession } from '../../../../lib/http';
import { ApiError } from '../../../../lib/errors';
import { limitIp } from '../../../../lib/limits';
import { createShare } from '../../../../lib/shares';

export const POST = api(async (c) => {
  requireOrigin(c.request);
  const { simulationId } = await jsonBody(c.request, ['simulationId']);
  const key = idempotencyKey(c.request);
  const sessionId = await requireSession(c);
  if (typeof simulationId !== 'string' || !simulationId || simulationId.length > 255) throw new ApiError('INVALID_REQUEST');
  await limitIp('share', clientIp(c), 60);
  const { created, body } = await createShare({ sessionId, key, simulationId });
  return json(body, created ? 201 : 200);
});
