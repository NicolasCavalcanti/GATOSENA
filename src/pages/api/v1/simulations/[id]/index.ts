import { api, clientIp, json, PRIVATE, requireSession } from '../../../../../lib/http';
import { limitIp } from '../../../../../lib/limits';
import { loadExecution, simulationView } from '../../../../../lib/simulations';

export const GET = api(async (c, requestId) => {
  await limitIp('read', clientIp(c), 600);
  const e = await loadExecution(c.params.id!, await requireSession(c));
  return json(await simulationView(e, requestId), 200, e.status === 'pending' ? { ...PRIVATE, 'retry-after': '2' } : PRIVATE);
});
