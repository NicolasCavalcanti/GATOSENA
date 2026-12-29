import { defineConfig } from 'astro/config';

const target = process.env.DEPLOY_TARGET ?? (process.env.NETLIFY ? 'netlify' : 'node');
const adapter = target === 'netlify'
  ? (await import('@astrojs/netlify')).default({ edgeMiddleware: false })
  : (await import('@astrojs/node')).default({ mode: 'standalone' });

export default defineConfig({
  site: process.env.SITE_URL ?? 'http://localhost:4321',
  output: 'server',
  adapter,
  trailingSlash: 'ignore',
  // CSS embutido evita uma requisição que atrasa a primeira pintura.
  build: { inlineStylesheets: 'always' },
  // A origem é conferida em cada mutação por src/lib/http.ts, inclusive atrás de proxy.
  security: { checkOrigin: false },
  devToolbar: { enabled: false },
  vite: {
    build: { assetsInlineLimit: 0 }, // a política de conteúdo proíbe scripts embutidos
    ssr: { external: ['@resvg/resvg-js', '@electric-sql/pglite', 'pg'] },
  },
});
