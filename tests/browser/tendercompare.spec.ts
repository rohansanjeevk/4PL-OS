// Offers compared on a chart and trucks on one clock (#1078): a limit set with the keyboard and by dragging rules
// carriers out of view without touching the shares; a stop on the trip timeline opens that trip's map.
import type { Locator, Page } from '@playwright/test';
import { test, expect, loadDemo } from './fixtures';

const shots = process.env.SHOTS;
/** Screenshots for a person to look at, once colours have settled; only when SHOTS names a folder. */
async function shoot(page: Page, name: string, at: Locator) {
  if (!shots) return;
  for (const [suffix, width, height, colorScheme] of [['light', 1440, 950, 'light'], ['dark', 1440, 950, 'dark'], ['390', 390, 844, 'light']] as const) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme });
    await at.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${shots}/${name}-${suffix}.png` });
  }
  await page.setViewportSize({ width: 1440, height: 950 });
}

test('a limit rules bids out of view and leaves the shares alone', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await app.open('analytics');
  await page.getByRole('button', { name: 'Tenders', exact: true }).click();
  await page.getByRole('button', { name: 'New tender' }).click();
  await page.getByRole('table', { name: 'Lanes to tender' }).getByRole('checkbox').first().check();
  await page.getByRole('button', { name: /Open the tender on 1 lane/ }).click();
  await page.getByRole('button', { name: 'Add practice bids' }).click();
  const chart = page.getByTestId('bid-compare');
  await expect(chart).toContainText('carriers. Drag a line');
  const carriers = chart.getByTestId('compare-carrier');
  const total = await carriers.count();
  expect(total).toBeGreaterThan(1);
  const shares = page.getByRole('region', { name: /^Bids on / }).getByRole('spinbutton');
  const before = await shares.evaluateAll((xs) => xs.map((x) => (x as HTMLInputElement).value));

  // keyboard: the tightest price leaves nobody, the open end is no limit
  const price = chart.getByRole('slider', { name: 'Price' });
  await price.focus();
  await price.press('Home');
  await expect(chart).toContainText(`0 of ${total} carriers are within your limits`);
  await expect(chart).toContainText('Out on price');
  await price.press('End');
  await expect(price).toHaveAttribute('aria-valuetext', 'no limit');
  await expect(chart).toContainText('carriers. Drag a line');

  // dragging: some of the way in
  await price.scrollIntoViewIfNeeded();
  const h = (await price.boundingBox())!;
  await page.mouse.move(h.x + h.width / 2, h.y + 9);
  await page.mouse.down();
  await page.mouse.move(h.x - 95, h.y + 9, { steps: 6 });
  await page.mouse.up();
  await expect(price).toHaveAttribute('aria-valuetext', /^at most ₹/);
  await expect(chart).toContainText(`of ${total} carriers are within your limits`);
  await shoot(page, 'tender', chart);
  expect(await shares.evaluateAll((xs) => xs.map((x) => (x as HTMLInputElement).value))).toEqual(before);
  await chart.getByRole('button', { name: 'Clear the limits' }).click();
  await expect(chart.locator('[data-out="true"]')).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

test('carriers for a load leg compare, and a stop on the trip timeline opens its map', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await app.open('orders');
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Generate 12 sample orders' }).click();
  for (let i = 0; i < 4; i++) await main.getByRole('button', { name: '+ 10 sample orders' }).click();
  await main.getByRole('button', { name: 'Trips', exact: true }).click();
  const view = main.getByLabel('Trip planning');
  await view.getByTestId('road-time').locator('summary').click();
  await view.getByRole('button', { name: 'Add sample no-entry hours' }).click();
  await expect(view.getByRole('table', { name: 'No-entry windows' })).toBeVisible();
  await view.getByTestId('road-time').locator('summary').click();
  await view.getByLabel('Day').fill(new Date(Date.now() + 8 * 864e5).toISOString().slice(0, 10));
  // the site and client with the most orders, so there is more than one stop to draw
  const plan = view.getByRole('button', { name: /^Plan trips for \d+ orders?$/ });
  const size = async () => Number(/\d+/.exec((await plan.textContent()) ?? '')?.[0] ?? 0);
  const pick = (l: string) => view.locator('label').filter({ hasText: new RegExp(`^${l}`) }).locator('select');
  const values = (l: string) => pick(l).locator('option').evaluateAll((xs) => xs.map((x) => (x as HTMLOptionElement).value));
  let best = { n: 0, site: '', client: '' };
  for (const site of await values('From')) {
    await pick('From').selectOption(site);
    for (const client of await values('Client')) {
      await pick('Client').selectOption(client);
      if ((await size()) > best.n) best = { n: await size(), site, client };
    }
  }
  await pick('From').selectOption(best.site);
  await pick('Client').selectOption(best.client);
  await plan.click();
  const line = view.getByTestId('trip-timeline');
  await expect(line).toBeVisible({ timeout: 60_000 });
  const stop = line.getByTestId('timeline-stop').first();
  await stop.focus();
  await expect(line.getByTestId('timeline-readout')).toContainText(/Trip 1, stop 1, .+: arrives .+, needed by/);
  // hours typed in for that stop's city: the truck waits, and the hours it is closed are drawn
  const at = (await view.getByTestId('trip').first().locator('tbody tr').first().locator('td').nth(1).textContent())!.trim();
  const rt = view.getByTestId('road-time');
  await rt.locator('summary').click();
  const form = rt.getByRole('form', { name: 'No-entry window' });
  await form.getByLabel('City').fill('Test city');
  await form.getByLabel('Centre').selectOption({ label: at });
  await form.getByLabel('Radius km').fill('5');
  await form.getByLabel('No entry from').fill('00:00');
  await form.getByLabel('No entry to').fill('23:59');
  await form.getByLabel('Applies to light trucks').check();
  await form.getByLabel('Source of the rule').fill('Test notice');
  await form.getByRole('button', { name: 'Add no-entry hours' }).click();
  await expect(rt.getByRole('table', { name: 'No-entry windows' })).toContainText('Test city');
  await rt.locator('summary').click();
  await plan.click();
  await expect(line.locator('[data-kind="wait"]').first()).toBeVisible({ timeout: 60_000 });
  await expect(line.locator('[data-kind="closed"]').first()).toBeVisible();
  await expect(line).toContainText('City ahead closed to this truck');
  await shoot(page, 'trips', line);
  await stop.click();
  const first = view.getByTestId('trip').first();
  await expect(first.getByTestId('trip-map')).toBeVisible({ timeout: 30_000 });
  await first.getByRole('button', { name: 'Hide the map' }).click();
  await first.getByRole('button', { name: 'Approve as a load' }).click();
  await expect(first.getByRole('button', { name: /^Approved as LD-/ })).toBeVisible({ timeout: 30_000 });

  await main.getByRole('button', { name: /^Loads & tenders/ }).first().click();
  const chart = main.getByTestId('bid-compare').first();
  await expect(chart).toContainText('carriers. Drag a line');
  const transit = chart.getByRole('slider', { name: 'Transit, days' });
  await transit.press('Home');
  await expect(chart.locator('[data-out="true"]').first()).toContainText('Out on transit');
  await transit.press('End');
  for (let i = 0; i < 12; i++) await transit.press('ArrowLeft');
  await shoot(page, 'load', chart);
  expect(app.errors).toEqual([]);
});
