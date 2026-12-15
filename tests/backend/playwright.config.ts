// Sign-in end to end: the standalone build against a running Supabase. See tests/backend/signin.spec.ts.
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  workers: 1,
  reporter: 'list',
  use: { browserName: 'chromium', viewport: { width: 1440, height: 1000 }, baseURL: process.env.APP_URL ?? 'http://localhost:4173', trace: 'retain-on-failure' },
  webServer: process.env.APP_URL ? undefined : { command: 'pnpm exec vite preview --port 4173 --strictPort', cwd: '../..', port: 4173, reuseExistingServer: true },
});
