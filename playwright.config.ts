import { defineConfig, devices } from '@playwright/test';
import { TOKEN_TESTE, URL_TESTE as url } from './tests/e2e/setup';
export default defineConfig({
  globalSetup: './tests/e2e/setup.ts',
  testDir: 'tests/e2e', fullyParallel: true, workers: 4, timeout: 30_000, reporter: 'list',
  use: { baseURL: url, locale: 'pt-BR', timezoneId: 'Asia/Tokyo' }, // fuso do aparelho não pode interferir
  projects: [{ name: 'celular', use: { ...devices['Pixel 7'] } }, { name: 'computador', use: { viewport: { width: 1440, height: 900 } } }],
  webServer: { command: 'node dist/server/entry.mjs', url, reuseExistingServer: false,
    env: { APP_ENV: 'test', SITE_URL: url, HOST: '127.0.0.1', PORT: '4401', SOURCE_MODE: 'demo', ENGINE_TEST_DOUBLE: 'true', MOTOR_TOKEN: TOKEN_TESTE, GTM_ID: 'GTM-TESTE', CONTACT_EMAIL: 'contato@exemplo.test', OPERATOR_NAME: 'Operador de Teste', OPERATOR_DOCUMENT: 'documento de teste' } },
});
