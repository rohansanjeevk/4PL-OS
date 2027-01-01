// Shared set-up for the browser tests: serves the artifact folder (pnpm build:artifact) over HTTP under a sub-path,
// as Claude does, opens it, answers the few allowed outside
// requests locally (so no test depends on the network), stops the globe animating, and collects
// page errors and console errors so a test can assert there were none.
import { test as base, expect, type Locator, type Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { ALLOWED_HOSTS } from '../../scripts/bundle-hosts.mjs';
import { startServer } from '../../scripts/serve-artifact.mjs';

/** The artifact folder; ARTIFACT=path/to/folder tests another copy. */
export const ARTIFACT_DIR = resolve(process.env.ARTIFACT ?? 'artifact');

/** For a file whose tests open a map or a 3D view: `test.use(WITH_3D)` at the top. Without it the browser has no WebGL or
 *  WebGPU, so the app shows its flat versions and a 3D view logs an error, which fails a test that checks for none.
 *  The test machines draw it in software, where every pixel costs time, so the window is a small computer's (#879). */
export const WITH_3D = { viewport: { width: 1120, height: 720 }, launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } };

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
    // The font stylesheet is asked for once the browser is idle (#2123), so wait until that request
    // has been made: a test counting outside requests from here then starts after it, as it did
    // when the fonts were asked for before the first paint.
    await expect.poll(() => outside.some((u) => new URL(u).hostname === 'fonts.googleapis.com'), { timeout: 5000 }).toBe(true);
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

/**
 * Lets a test move the page's clock on with `ahead`; call it before opening the app. Time passes as usual until then.
 * With `startAt`, the page's clock starts at that moment instead of now (#1390: a test pinned to a weekday) and runs on from it.
 * Playwright's clock also swaps the browser's frame timer for a plain 16 ms one, which asks a software-drawn map for
 * frames faster than it can paint them (a screenshot then took up to a minute), so the browser's own one is put back.
 */
export async function movableClock(page: Page, startAt?: number) {
  await page.addInitScript(() => {
    const w = window as unknown as { __frames: [typeof requestAnimationFrame, typeof cancelAnimationFrame] };
    w.__frames = [window.requestAnimationFrame.bind(window), window.cancelAnimationFrame.bind(window)];
  });
  await page.clock.install(startAt != null ? { time: startAt } : undefined);
  await page.addInitScript(() => {
    const [ask, cancel] = (window as unknown as { __frames: [typeof requestAnimationFrame, typeof cancelAnimationFrame] }).__frames;
    window.requestAnimationFrame = (cb) => ask(() => cb(performance.now()));
    window.cancelAnimationFrame = cancel;
  });
}

/**
 * Waits for something the simulator brings about in a minute or more, by moving the page's clock on 20 seconds at a time
 * (#879). The test calls `movableClock` before it opens the app.
 */
export async function ahead(page: Page, seen: Locator, message: string) {
  await expect(async () => {
    if (!(await seen.isVisible())) await page.clock.fastForward(20_000);
    await expect(seen, message).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 180_000 });
}

/** Waits until the guide has an answer for its step, and gives it: 'found', 'empty' or 'missing'. It asks at every frame:
 *  over some 190 steps, `expect`'s growing pauses came to 20 s (#879). */
export async function guideAnswer(page: Page): Promise<string> {
  const at = await page.waitForFunction(() => {
    const now = document.querySelector('[aria-label="Guided demo"]')?.getAttribute('data-step');
    return now && now !== 'looking' ? now : null;
  }, undefined, { timeout: 20_000 });
  return (await at.jsonValue())!;
}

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

/**
 * A shipment on its way with no papers, by its reference: one of the demo's, `from` a given origin if named, with the
 * papers the simulator gave it taken out of this browser's store. A test that attaches its own papers starts from this,
 * so it never depends on which papers a random demo shipment happened to get (#1228).
 */
export async function paperless(page: Page, from?: string): Promise<string> {
  let ref = '';
  await expect(async () => {
    ref = await page.evaluate((origin) => {
      type Ev = { type: string; shipmentId: string; classifier?: string; code?: string; plan?: { ref: string; origin: string; sim?: unknown } };
      type Stored = { event?: Ev; events?: Ev[] };
      const KEY = 'fourpl-os-local-v1';
      const store = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Stored>;
      const all = Object.values(store).flatMap((d) => (d.event ? [d.event] : (d.events ?? [])));
      const acts = (id: string) => new Set(all.filter((e) => e.shipmentId === id && e.type === 'MILESTONE' && e.classifier === 'ACT').map((e) => e.code));
      const moving = (id: string) => (acts(id).has('DEPARTED') || acts(id).has('PICKED_UP')) && !acts(id).has('ARRIVED') && !acts(id).has('DELIVERED');
      const s = all.find((e) => e.type === 'SHIPMENT_CREATED' && (!origin || e.plan!.origin === origin) && moving(e.shipmentId));
      if (!s) return '';
      delete s.plan!.sim; // the simulator adds nothing more to it
      const gone = (e: Ev) => e.type === 'DOC_ATTACHED' && e.shipmentId === s.shipmentId;
      const kept = Object.entries(store).filter(([, d]) => !(d.event && gone(d.event))).map(([path, d]) => [path, d.events ? { ...d, events: d.events.filter((e) => !gone(e)) } : d]);
      localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(kept)));
      return s.plan!.ref;
    }, from);
    expect(ref).not.toBe('');
    await page.reload();
    await expect(page.locator('main')).toBeVisible();
    // a write that was waiting when the page closed could have put them back
    const back = await page.evaluate((r) => {
      const evs = Object.values(JSON.parse(localStorage.getItem('fourpl-os-local-v1') ?? '{}') as Record<string, { event?: { type: string }; events?: { type: string }[] }>).flatMap((d) => (d.event ? [d.event] : (d.events ?? []))) as { type: string; shipmentId: string; plan?: { ref: string; sim?: unknown } }[];
      const s = evs.find((e) => e.plan?.ref === r)!;
      return !!s.plan!.sim || evs.some((e) => e.type === 'DOC_ATTACHED' && e.shipmentId === s.shipmentId);
    }, ref);
    expect(back).toBe(false);
  }).toPass({ timeout: 60_000 });
  return ref;
}
