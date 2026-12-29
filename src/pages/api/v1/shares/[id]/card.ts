import { api, clientIp, png, REVALIDATE } from '../../../../../lib/http';
import { cachedCard, parseFormat } from '../../../../../lib/cards';
import { limitIp } from '../../../../../lib/limits';
import { loadShare } from '../../../../../lib/shares';

export const GET = api(async (c) => {
  const format = parseFormat(c.url.searchParams.get('format'), ['preview', 'story', 'portrait']);
  await limitIp('pubcard', clientIp(c), 120);
  const s = await loadShare(c.params.id!);
  return png(await cachedCard({ shareId: s.id }, s.snapshot, format), REVALIDATE, `gatosena-${format}.png`);
});
