import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['tests/unit/**/*.test.ts'], env: { APP_ENV: 'test', ENGINE_TEST_DOUBLE: '', DATABASE_URL: '', CRON_SECRET: '', APP_SECRET: '', ALLOWED_ORIGINS: '', SOURCE_MODE: 'manual', ENGINE_COMMAND: 'node tests/fixtures/motor.mjs', SITE_URL: 'https://gatosena.test' }, testTimeout: 20_000, hookTimeout: 30_000 } });
