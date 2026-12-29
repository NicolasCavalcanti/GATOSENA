import type { APIRoute } from 'astro';
import { env } from '../lib/env';
export const GET: APIRoute = () => new Response(env.isProduction
  // /s/ fica liberado: o robô precisa ler a página para respeitar o noindex e montar a prévia social.
  ? `User-agent: *\nAllow: /api/v1/shares/\nDisallow: /api/\nDisallow: /admin\n\nSitemap: ${env.siteUrl}/sitemap.xml\n`
  : 'User-agent: *\nDisallow: /\n', { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
