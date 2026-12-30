import { randomUUID } from 'node:crypto';
import type { APIContext, APIRoute } from 'astro';
import { env } from './env';
import { ApiError } from './errors';
import { readSession } from './session';

export const PRIVATE = { 'cache-control': 'private, no-store' };
export const REVALIDATE = { 'cache-control': 'no-cache, must-revalidate' };

export const json = (body: unknown, status = 200, headers: Record<string, string> = PRIVATE) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers } });

export function errorResponse(e: unknown, requestId: string) {
  const err = e instanceof ApiError ? e : new ApiError('SERVICE_UNAVAILABLE');
  if (err !== e) console.error(JSON.stringify({ level: 'error', msg: 'unhandled', requestId, error: (e as Error)?.message }));
  const h: Record<string, string> = { ...PRIVATE };
  if (err.opts.retryAfter) h['retry-after'] = String(err.opts.retryAfter);
  if (err.status === 401) h['www-authenticate'] = 'Bearer';
  return json({ error: { code: err.code, message: err.message, requestId, ...(err.opts.fields ? { fields: err.opts.fields } : {}) } }, err.status, h);
}
export const api = (fn: (c: APIContext, requestId: string) => Promise<Response>): APIRoute => async (c) => {
  const id = randomUUID();
  try { return await fn(c, id); } catch (e) { return errorResponse(e, id); }
};

export function requireOrigin(r: Request) {
  const o = r.headers.get('origin');
  if (!o || !env.allowedOrigins.includes(o)) throw new ApiError('FORBIDDEN_ORIGIN');
}
export async function requireSession(c: APIContext) {
  const s = await readSession(c.cookies);
  if (!s) throw new ApiError('NOT_FOUND');
  return s;
}
export function idempotencyKey(r: Request) {
  const k = r.headers.get('idempotency-key');
  if (!k || k.length > 255) throw new ApiError('INVALID_REQUEST', { fields: { 'Idempotency-Key': 'Cabeçalho obrigatório.' } });
  return k;
}
export async function jsonBody(r: Request, keys: string[], max = 2_000): Promise<Record<string, unknown>> {
  if (r.headers.get('content-type')?.split(';')[0]!.trim().toLowerCase() !== 'application/json') throw new ApiError('UNSUPPORTED_MEDIA_TYPE');
  const raw = await r.text();
  if (raw.length > max) throw new ApiError('INVALID_REQUEST');
  let v: any;
  try { v = JSON.parse(raw); } catch { throw new ApiError('INVALID_REQUEST'); }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new ApiError('INVALID_REQUEST');
  if (Object.keys(v).some((k) => !keys.includes(k)) || keys.some((k) => !(k in v))) throw new ApiError('INVALID_REQUEST');
  return v;
}
/** Mantém o trabalho vivo depois da resposta em ambientes serverless. */
export const keepAlive = (c: APIContext) => (p: Promise<unknown>) => { (c.locals as any).netlify?.context?.waitUntil?.(p); };
export function clientIp(c: APIContext) {
  const n = (c.locals as any).netlify?.context?.ip;
  if (n) return n as string;
  try { return c.clientAddress; } catch { return 'desconhecido'; }
}
/** País informado pela hospedagem, como BR. Fora da Netlify não existe. */
export const clientCountry = (c: APIContext) => (c.locals as any).netlify?.context?.geo?.country?.code as string | undefined;
export const png = (b: Uint8Array, headers: Record<string, string>, filename?: string) =>
  new Response(b as any, { headers: { 'content-type': 'image/png', 'content-length': String(b.byteLength), ...(filename ? { 'content-disposition': `inline; filename="${filename}"` } : {}), ...headers } });
