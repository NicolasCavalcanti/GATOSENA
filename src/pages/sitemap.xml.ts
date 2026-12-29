import type { APIRoute } from 'astro';
import { env } from '../lib/env';
import { CONTENT_UPDATED, INDEXABLE } from '../lib/seo';
export const GET: APIRoute = () => new Response(
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${INDEXABLE.map((p) => `  <url><loc>${env.siteUrl}${p.path}</loc><lastmod>${CONTENT_UPDATED}</lastmod></url>`).join('\n')}\n</urlset>\n`,
  { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
