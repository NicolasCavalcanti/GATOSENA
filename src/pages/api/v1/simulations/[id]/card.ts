import { api, png, PRIVATE, requireSession } from '../../../../../lib/http';
import { cachedCard, parseFormat } from '../../../../../lib/cards';
import { ApiError } from '../../../../../lib/errors';
import { limit } from '../../../../../lib/limits';
import { loadExecution } from '../../../../../lib/simulations';

export const GET = api(async (c) => {
  const session = await requireSession(c);
  const format = parseFormat(c.url.searchParams.get('format'), ['story', 'portrait']);
  await limit(`card:${session}`, 10);
  const e = await loadExecution(c.params.id!, session);
  if (e.status !== 'ready') throw new ApiError('SIMULATION_NOT_READY');
  const img = await cachedCard({ executionId: e.id }, { draw: e.draw, numberCount: e.number_count, numbers: e.numbers! }, format);
  return png(img, PRIVATE, `gatosena-concurso-${e.draw.number}-${format}.png`);
});
