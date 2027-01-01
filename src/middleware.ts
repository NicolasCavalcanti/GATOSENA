import { defineMiddleware } from 'astro:middleware';
import { env } from './lib/env';

const GTM = ' https://www.googletagmanager.com', GA = `${GTM} https://*.google-analytics.com`;
/** Com `ga`, libera só os endereços do Google Analytics sem anúncios: developers.google.com/tag-platform/security/guides/csp */
const csp = (ga: boolean) => [
  "default-src 'self'", `script-src 'self'${ga ? GTM : ''}`, `style-src 'self' 'unsafe-inline'${ga ? GTM : ''}`, `img-src 'self' data: blob:${ga ? GA : ''}`, "font-src 'self'",
  `connect-src 'self'${ga ? `${GA} https://*.google.com` : ''}`, "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
].join('; ');

export const onRequest = defineMiddleware(async (c, next) => {
  const { pathname, search } = c.url;
  const read = c.request.method === 'GET' || c.request.method === 'HEAD';
  if (read && !pathname.startsWith('/api/')) {
    // Um único endereço por página: domínio canônico e sem barra final.
    const site = new URL(env.siteUrl), host = c.request.headers.get('host');
    const wrongHost = env.isProduction && host && host !== site.host;
    const slash = pathname.length > 1 && pathname.endsWith('/');
    if (wrongHost || slash) {
      const path = `/${pathname.replace(/^\/+|\/+$/g, '')}`;
      return new Response(null, { status: 301, headers: { location: (wrongHost ? site.origin : '') + path + search } });
    }
  }
  const res = await next();
  const h = res.headers;
  const admin = pathname.startsWith('/admin');
  if (import.meta.env.PROD) h.set('content-security-policy', csp(!!env.gtmId && !admin));
  h.set('x-content-type-options', 'nosniff');
  h.set('referrer-policy', 'strict-origin-when-cross-origin');
  h.set('permissions-policy', 'camera=(), microphone=(), geolocation=(), payment=(), web-share=(self), clipboard-write=(self)');
  if (admin) h.set('cross-origin-opener-policy', 'same-origin-allow-popups'); // nas páginas públicas, impediria o Tag Assistant de se conectar
  if (env.siteUrl.startsWith('https:')) h.set('strict-transport-security', 'max-age=31536000');
  if (!env.isProduction) h.set('x-robots-tag', 'noindex, nofollow');
  else if (pathname.startsWith('/api/') || admin) h.set('x-robots-tag', 'noindex');
  else if (pathname.startsWith('/s/')) h.set('x-robots-tag', 'noindex, follow');
  return res;
});
