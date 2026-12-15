// Shared set-up for the browser tests: opens bundle.html from disk, answers the few allowed outside
// requests locally (so no test depends on the network), stops the globe animating, and collects
// page errors and console errors so a test can assert there were none.
import { test as base, expect, type Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ALLOWED_HOSTS } from '../../scripts/bundle-hosts.mjs';

export const BUNDLE_PATH = resolve(process.env.BUNDLE ?? 'bundle.html');

export interface App {
  page: Page;
  errors: string[];
  outside: string[];
  open: (hash?: string) => Promise<void>;
}

export async function prepare(page: Page, url: string): Promise<App> {
  const errors: string[] = [];
  const outside: string[] = [];
  page.on('pageerror', (e) => errors.push(`page: ${String(e).slice(0, 300)}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 300)}`);
  });
  await page.addInitScript('window.__GLOBE_STATIC = true;');
  await page.route(/^https?:\/\//, (route) => {
    const u = route.request().url();
    outside.push(u);
    const host = new URL(u).hostname;
    if (ALLOWED_HOSTS.includes(host)) {
      const type = route.request().resourceType();
      return route.fulfill({ status: 200, contentType: type === 'stylesheet' ? 'text/css' : 'text/plain', body: '' });
    }
    return route.abort();
  });
  const open = async (hash = '') => {
    await page.goto(url + (hash ? `#${hash}` : ''));
    await expect(page.locator('main')).toBeVisible();
  };
  return { page, errors, outside, open };
}

export const test = base.extend<{ app: App }>({
  app: async ({ page }, use) => {
    if (!existsSync(BUNDLE_PATH)) throw new Error(`${BUNDLE_PATH} not found: run pnpm build:artifact first`);
    await use(await prepare(page, pathToFileURL(BUNDLE_PATH).href));
  },
});
export { expect };

/** Loads the guided demo's practice network (about 100 shipments in flight and 60 days of history), then leaves the demo. */
export async function loadDemo(app: App) {
  const { page } = app;
  await app.open();
  await page.getByRole('button', { name: 'Guided demo' }).click();
  await page.getByRole('button', { name: 'Load the demo data' }).click();
  await expect
    .poll(async () => {
      const m = /(\d+) shipments tracked, (\d+) delivered/.exec(await page.locator('body').innerText());
      return m ? Number(m[1]) >= 60 && Number(m[2]) >= 20 : false;
    }, { timeout: 90_000, message: 'demo data loaded' })
    .toBe(true);
  await page.getByRole('button', { name: 'Exit the guided demo' }).click();
}
