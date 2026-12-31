import path from 'node:path';
import { defineConfig } from '@playwright/test';

/**
 * Sign-in in a real browser, on any computer: `npm run test:e2e:signin`.
 * Starts its own Next server and a pretend database, and uses the installed Chrome (PLAYWRIGHT_CHANNEL to change it).
 * Nothing here reaches the live site, the real database or the parent platform.
 */
const PORT = process.env.PLAYWRIGHT_PORT ?? '3012';
const DB_PORT = process.env.FAKE_SUPABASE_PORT ?? '54399';
const web = path.resolve(__dirname, '../..');

export default defineConfig({
  testDir: '.',
  outputDir: path.join(web, 'test-results/signin'),
  timeout: 60_000,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: process.env.PLAYWRIGHT_CHANNEL ?? 'chrome',
    locale: 'he-IL',
    viewport: { width: 390, height: 844 },
    screenshot: 'only-on-failure',
  },
  webServer: [
    { command: 'node fake-supabase.mjs', cwd: __dirname, url: `http://127.0.0.1:${DB_PORT}/`, env: { FAKE_SUPABASE_PORT: DB_PORT }, reuseExistingServer: false },
    {
      command: `npm run dev -- --port ${PORT}`,
      cwd: web,
      url: `http://localhost:${PORT}/login`,
      timeout: 180_000,
      reuseExistingServer: false,
      env: {
        NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${DB_PORT}`,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: 'pretend-anon-key',
        SUPABASE_SERVICE_ROLE_KEY: 'pretend-service-key',
        PLATFORM_ID_CLIENT_SECRET: 'pretend-secret-'.repeat(3),
        PLATFORM_PARENT_ORIGIN: 'https://parent.example.test',
        // Without this a start on localhost is sent to the live host first (lib/central/parent-connect.ts).
        PLATFORM_ID_APP_ORIGINS: `http://localhost:${PORT}`,
      },
    },
  ],
});
