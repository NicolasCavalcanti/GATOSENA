import { api, clientIp, json, requireOrigin, REVALIDATE } from '../../../../../lib/http';
import { limitIp } from '../../../../../lib/limits';
import { loadShare, revokeShare, shareView } from '../../../../../lib/shares';

export const GET = api(async (c) => {
  await limitIp('read', clientIp(c), 600);
  return json(await shareView(await loadShare(c.params.id!)), 200, REVALIDATE);
});
export const DELETE = api(async (c) => {
  requireOrigin(c.request);
  await limitIp('revoke', clientIp(c), 30);
  await revokeShare(c.params.id!, c.request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1] ?? null);
  return new Response(null, { status: 204, headers: { 'cache-control': 'private, no-store' } });
});
