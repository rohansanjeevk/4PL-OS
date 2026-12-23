// Shared set-up for the browser tests: serves the artifact folder (pnpm build:artifact) over HTTP under a sub-path,
// as Claude does, opens it, answers the few allowed outside
// requests locally (so no test depends on the network), stops the globe animating, and collects
// page errors and console errors so a test can assert there were none.
import { test as base, expect, type Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { ALLOWED_HOSTS } from '../../scripts/bundle-hosts.mjs';
import { startServer } from '../../scripts/serve-artifact.mjs';

/** The artifact folder; ARTIFACT=path/to/folder tests another copy. */
export const ARTIFACT_DIR = resolve(process.env.ARTIFACT ?? 'artifact');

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
  // the same practice shipments every run (kernel/sim.ts): random ones left a test without the case it needs now and
  // then (#879). PRACTICE_SEED=n tries another set.
  await page.addInitScript(`window.__GLOBE_STATIC = true; window.__PRACTICE_SEED = ${Number(process.env.PRACTICE_SEED) || 1};`);
  const own = new URL(url).origin;
  await page.route(/^https?:\/\//, (route) => {
    const u = route.request().url();
    if (u.startsWith(own + '/')) return route.continue();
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

/** Serves a folder for the length of one worker's tests. */
export async function serve(dir: string) {
  if (!existsSync(resolve(dir, 'index.html'))) throw new Error(`${dir}/index.html not found: run pnpm build:artifact first`);
  return startServer(dir);
}

export const test = base.extend<{ app: App }, { site: { url: string; requests: string[] } }>({
  site: [
    async ({}, use) => {
      const s = await serve(ARTIFACT_DIR);
      await use(s);
      await s.close();
    },
    { scope: 'worker' },
  ],
  app: async ({ page, site }, use) => {
    await use(await prepare(page, site.url + 'index.html'));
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

/**
 * Sample rate cards, from Freight audit (on its Rate cards or Invoices tab). The sandbox seeds them a few seconds
 * after it holds simulated shipments (#430), so the button is pressed only when they are not there yet; either way
 * this waits until the Rate cards tab counts some.
 */
export async function sampleRateCards(page: Page) {
  const main = page.locator('main');
  const cards = main.getByRole('button', { name: /^Rate cards \([1-9]/ });
  const btn = main.getByRole('button', { name: 'Publish rate cards from current market quotes' }).first();
  await expect(cards.or(btn).first()).toBeVisible({ timeout: 30_000 });
  if (!(await cards.isVisible())) await btn.click({ timeout: 5_000 }).catch(() => {}); // the seed may land first
  await expect(cards).toBeVisible({ timeout: 30_000 });
}
