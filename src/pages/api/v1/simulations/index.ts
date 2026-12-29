import { api, clientIp, idempotencyKey, json, jsonBody, keepAlive, PRIVATE, requireOrigin, requireSession } from '../../../../lib/http';
import { ApiError } from '../../../../lib/errors';
import { limitIp } from '../../../../lib/limits';
import { createSimulation, simulationView } from '../../../../lib/simulations';

export const POST = api(async (c, requestId) => {
  requireOrigin(c.request);
  const body = await jsonBody(c.request, ['drawId', 'numberCount']);
  const key = idempotencyKey(c.request);
  const sessionId = await requireSession(c);
  const { drawId, numberCount } = body;
  if (typeof drawId !== 'string' || !drawId || drawId.length > 255) throw new ApiError('INVALID_REQUEST', { fields: { drawId: 'Escolha uma data da lista.' } });
  if (typeof numberCount !== 'number' || !Number.isInteger(numberCount) || numberCount < 6 || numberCount > 20)
    throw new ApiError('INVALID_NUMBER_COUNT', { fields: { numberCount: 'Escolha de 6 a 20 dezenas.' } });
  await limitIp('sim', clientIp(c), 120);
  const { execution, replay } = await createSimulation({ sessionId, key, drawId, numberCount, keepAlive: keepAlive(c) });
  const view = await simulationView(execution, requestId);
  if (execution.status === 'pending') return json(view, 202, { ...PRIVATE, 'retry-after': '2' });
  return json(view, replay ? 200 : 201);
});
