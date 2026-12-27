// Practice data that shows what is built (#1153): a delivery day with multi-stop trips and a wait for no-entry hours,
// and the sample supplier map with simulated stock, so the risk cascade shows some sites running out and some not.
import type { Locator, Page } from '@playwright/test';
import { test, expect, loadDemo, WITH_3D } from './fixtures';

test.use(WITH_3D);

const shots = process.env.SHOTS;
/** Screenshots for a person to look at, once colours have settled; only when SHOTS names a folder. */
async function shoot(page: Page, name: string, at: Locator) {
  if (!shots) return;
  for (const [suffix, width, height, colorScheme] of [['light', 1440, 950, 'light'], ['dark', 1440, 950, 'dark'], ['390', 390, 844, 'light']] as const) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme });
    await at.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${shots}/${name}-${suffix}.png` });
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 1440, height: 950 });
}

test('a practice delivery day makes trips with several stops, one waiting for no-entry hours', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await app.open('orders');
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Trips', exact: true }).click();
  const view = main.getByLabel('Trip planning');
  const add = view.getByRole('button', { name: 'Add a practice delivery day' });
  await add.click();
  const plan = view.getByRole('button', { name: 'Plan trips for 9 orders' });
  await expect(plan).toBeVisible({ timeout: 30_000 });
  // asking again adds nothing: the same day has the same orders
  await add.click();
  await expect(plan).toBeEnabled();
  await plan.click();
  const line = view.getByTestId('trip-timeline');
  await expect(line).toBeVisible({ timeout: 60_000 });
  // more stops than trips, and a truck held at the city edge
  expect(await line.getByTestId('timeline-stop').count()).toBeGreaterThan((await view.getByTestId('trip').count()) + 1);
  await expect(line.locator('[data-kind="wait"]').first()).toBeVisible();
  await expect(line.locator('[data-kind="closed"]').first()).toBeVisible();
  await expect(view).toContainText('Practice data: these orders are simulated');
  await shoot(page, 'trips', line);
  const waits = view.getByTestId('trip').filter({ hasText: 'waiting for Mumbai (practice) no-entry hours' }).first();
  await expect(waits).toBeVisible();
  await waits.getByRole('button', { name: 'Show on a map' }).click();
  await expect(waits.getByTestId('trip-map')).toBeVisible({ timeout: 30_000 });
  await shoot(page, 'trip-map', waits.getByTestId('trip-map'));
  await waits.getByRole('button', { name: 'Approve as a load' }).click();
  await expect(waits.getByRole('button', { name: /^Approved as LD-/ })).toBeVisible({ timeout: 30_000 });
  expect(app.errors).toEqual([]);
});

test('the sample supplier map comes with stock: some sites run out, some last', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await app.open('network');
  await page.getByRole('button', { name: /^Supplier risk/ }).click();
  const risk = page.getByLabel('Supplier risk');
  await risk.getByRole('button', { name: 'Use a sample supplier map' }).click();
  await expect(risk).toContainText('simulated stock counts for its items recorded', { timeout: 30_000 });
  await page.getByRole('button', { name: /^Risk & resilience/ }).click();
  const cas = page.locator('main').getByLabel('Risk cascade', { exact: true });
  const pick = cas.getByLabel('Node lost in the cascade');
  await pick.selectOption((await pick.locator('option', { hasText: 'Sample raw material mill (tier 3)' }).getAttribute('value'))!);
  await cas.getByText('The cascade as a table').click();
  const sites = cas.getByRole('table', { name: 'Risk cascade as a table' }).getByRole('row').filter({ hasText: /^Site: / });
  await expect(sites.filter({ hasText: /day \d+\.\d/ }).first()).toBeVisible();
  await expect(sites.filter({ hasText: 'lasts' }).first()).toBeVisible();
  await expect(sites.filter({ hasText: 'not known' })).toHaveCount(0);
  await cas.locator('#cascade-day').fill('12');
  await expect(cas.getByRole('list', { name: 'Nodes run out' }).getByRole('listitem').first()).toBeVisible();
  await expect(cas).toContainText('stock counts behind the sample suppliers are simulated');
  await shoot(page, 'cascade', page.getByTestId('risk-cascade'));
  if (shots) {
    await cas.getByRole('button', { name: 'Flat', exact: true }).click().catch(() => {});
    await shoot(page, 'cascade-flat', page.getByTestId('risk-cascade'));
  }
  expect(app.errors).toEqual([]);
});

test('control room: port names on the flat map at 390 px', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  // no WebGL, so the control room draws its flat map
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      return /webgl/.test(kind) ? null : (get as (...a: unknown[]) => unknown).call(this, kind, ...rest);
    } as typeof get;
  });
  await loadDemo(app);
  await app.open('tower');
  await page.locator('main').getByRole('button', { name: 'Open the control room' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  const map = page.getByTestId('cr-flat-map');
  await expect(map).toHaveAttribute('data-names', /^[1-9]/, { timeout: 30_000 });
  await shoot(page, 'control', map);
});
