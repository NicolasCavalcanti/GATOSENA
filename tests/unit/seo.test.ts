import { afterEach, expect, test, vi } from 'vitest';
import { GET as robots } from '../../src/pages/robots.txt';
import { GET as sitemap } from '../../src/pages/sitemap.xml';
afterEach(() => vi.unstubAllEnvs());
test('robots e sitemap de produção usam o domínio configurado e deixam de fora links e área restrita', async () => {
  vi.stubEnv('APP_ENV', 'production'); vi.stubEnv('SITE_URL', 'https://www.gatosena.com.br/');
  const r = await (await (robots as any)()).text(), s = await (await (sitemap as any)()).text();
  expect(r).toContain('Sitemap: https://www.gatosena.com.br/sitemap.xml'); expect(r).toContain('Allow: /api/v1/shares/'); expect(r).not.toContain('Disallow: /s');
  expect(s.match(/<loc>/g)).toHaveLength(6); expect(s).toContain('<loc>https://www.gatosena.com.br/</loc>'); for (const x of ['/s/', '/admin', '/apoio']) expect(s).not.toContain(x);
});
test('fora de produção os buscadores ficam bloqueados', async () => { expect(await (await (robots as any)()).text()).toBe('User-agent: *\nDisallow: /\n'); });
