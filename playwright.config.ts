// Browser tests: tests/browser/*.spec.ts against the artifact folder (pnpm build:artifact), served over HTTP
// under a sub-path by the fixtures. ARTIFACT=path/to/folder points them at another copy.
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/browser',
  testMatch: '*.spec.ts',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  // measured on 27 December 2026 (#879): three or four at once saved 5 to 8%, about what two runs of the same code differ by,
  // and four made a map test fail. The four processors are already busy drawing maps
  workers: process.env.CI ? 2 : undefined,
  retries: process.env.CI ? 1 : 0,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    browserName: 'chromium',
    viewport: { width: 1440, height: 1000 },
    // recording every test slowed the whole run; a failed test is recorded when CI tries it again (#879)
    trace: process.env.CI ? 'on-first-retry' : 'retain-on-failure',
    screenshot: 'only-on-failure',
    // 3D is off unless a file asks for it with `test.use(WITH_3D)` (fixtures.ts): drawn without a graphics card it took
    // a third of the time of tests that are not about it (#879)
    launchOptions: { args: ['--disable-3d-apis'] },
  },
});
