import type { APIRoute } from 'astro';
import { applySupportEvent, supportProvider } from '../../lib/support';

export const POST: APIRoute = async ({ request }) => {
  if (!supportProvider) return new Response(null, { status: 404 });
  let event;
  try { event = await supportProvider.verifyWebhook(request); } catch { return new Response(null, { status: 400 }); }
  await applySupportEvent(supportProvider.name, event);
  return new Response(null, { status: 204 });
};
