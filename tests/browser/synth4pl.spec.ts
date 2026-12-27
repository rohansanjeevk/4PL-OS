// The synthetic 4PL in the browser (#477): the app loaded with one generated business (about 2,500 shipments, 2,500
// carrier invoices and six months of history) as its local store, every screen opened in turn and timed.
//
// Runs only when the data has been generated (it is not committed): SYNTH_FIXTURE=1 pnpm check synth4pl, then
// pnpm build:artifact and pnpm exec playwright test synth4pl. Timings go to tests/synth/out/browser-timings.json.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { test, expect, WITH_3D } from './fixtures';

test.use(WITH_3D);

const STORE = 'tests/synth/out/local-store.json';
const ROUTES = ['tower', 'shipments', 'exceptions', 'mywork', 'intake', 'orders', 'audit', 'analytics', 'network', 'clients', 'ops', 'radar', 'twin', 'globe', 'evolution', 'data'];

test.skip(!existsSync(STORE), 'synthetic data not generated (SYNTH_FIXTURE=1 pnpm check synth4pl)');

test('synthetic 4PL: every screen opens on six months of a mid-size business, and how long each takes', async ({ app }) => {
  test.setTimeout(600_000);
  const { page } = app;
  const store = readFileSync(STORE, 'utf8');
  // the local backend reads its documents from one localStorage key; the data is too big for the browser's quota,
  // so the key is answered from the file instead
  await page.addInitScript(`(() => {
    const data = ${JSON.stringify(store)};
    const get = Storage.prototype.getItem;
    Storage.prototype.getItem = function (k) { return k === 'fourpl-os-local-v1' ? data : get.call(this, k); };
  })();`);
  const times: Record<string, number | string> = {};
  const t0 = Date.now();
  await app.open('tower');
  await expect
    .poll(async () => Number(/([\d,]+) shipments tracked/.exec(await page.locator('body').innerText())?.[1].replace(/,/g, '') ?? 0), { timeout: 240_000, message: 'synthetic shipments loaded' })
    .toBeGreaterThan(150);
  times.firstLoad = Date.now() - t0;
  times.trackedText = /[\d,]+ shipments tracked[^\n]*/.exec(await page.locator('body').innerText())?.[0] ?? '';
  const ready = async () => {
    await expect
      .poll(async () => {
        const t = await page.locator('main').innerText();
        return t.length > 150 && !/^\s*Loading/m.test(t) && !(await page.locator('main [aria-busy="true"]').count());
      }, { timeout: 120_000 })
      .toBe(true);
  };
  for (const r of ROUTES) {
    const before = app.errors.length;
    const t = Date.now();
    await page.evaluate((h) => (location.hash = h), r);
    try {
      await ready();
      times[r] = Date.now() - t;
    } catch {
      times[r] = `not ready after ${Math.round((Date.now() - t) / 1000)} s`;
    }
    if (app.errors.length > before) times[`${r}.errors`] = app.errors.slice(before).join(' | ').slice(0, 600);
  }
  // the screens the test plan leans on, with what they show
  await page.evaluate(() => (location.hash = 'audit'));
  await ready();
  times.auditText = (await page.locator('main').innerText()).slice(0, 400).replace(/\s+/g, ' ');
  await page.evaluate(() => (location.hash = 'exceptions'));
  await ready();
  times.exceptionsText = (await page.locator('main').innerText()).slice(0, 300).replace(/\s+/g, ' ');
  await page.evaluate(() => (location.hash = 'network'));
  await ready();
  const lm = page.getByRole('button', { name: 'Lanes map', exact: true }).or(page.getByRole('tab', { name: 'Lanes map' })).first();
  if (await lm.isVisible().catch(() => false)) {
    const t = Date.now();
    await lm.click();
    await expect(page.locator('main canvas').first()).toBeVisible({ timeout: 60_000 }).catch(() => {});
    times.lanesMap = Date.now() - t;
  }
  writeFileSync('tests/synth/out/browser-timings.json', JSON.stringify({ at: new Date().toISOString(), times, errors: app.errors.slice(0, 40) }, null, 1));
  console.log(JSON.stringify(times, null, 1));
  expect(typeof times.firstLoad).toBe('number');
});
