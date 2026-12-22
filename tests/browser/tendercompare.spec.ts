// Offers compared on a chart and trucks on one clock (#1078): a limit set with the keyboard and by dragging rules
// carriers out of view without touching the shares; a stop on the trip timeline opens that trip's map.
import { test, expect, loadDemo } from './fixtures';

const shots = process.env.SHOTS;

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
  if (shots) {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.screenshot({ path: `${shots}/tender-light.png` });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.screenshot({ path: `${shots}/tender-dark.png` });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 390, height: 844 });
    await chart.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${shots}/tender-390.png` });
  }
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
  await view.getByRole('button', { name: /^Plan trips for \d+ orders?$/ }).click();
  const line = view.getByTestId('trip-timeline');
  await expect(line).toBeVisible({ timeout: 60_000 });
  const stop = line.getByTestId('timeline-stop').first();
  await stop.focus();
  await expect(line.getByTestId('timeline-readout')).toContainText(/Trip 1, stop 1, .+: arrives .+, needed by/);
  if (shots) {
    await page.setViewportSize({ width: 1440, height: 950 });
    await line.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${shots}/trips-light.png` });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.screenshot({ path: `${shots}/trips-dark.png` });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 390, height: 844 });
    await line.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${shots}/trips-390.png` });
    await page.setViewportSize({ width: 1440, height: 950 });
  }
  await stop.click();
  const first = view.getByTestId('trip').first();
  await expect(first.getByTestId('trip-map')).toBeVisible({ timeout: 30_000 });
  await first.getByRole('button', { name: 'Hide the map' }).click();
  await first.getByRole('button', { name: 'Approve as a load' }).click();
  await expect(first.getByRole('button', { name: /^Approved as LD-/ })).toBeVisible({ timeout: 30_000 });

  await main.getByRole('button', { name: /^Loads & tenders/ }).first().click();
  const chart = main.getByTestId('bid-compare').first();
  await expect(chart).toContainText('carriers. Drag a line');
  const transit = chart.getByRole('slider', { name: 'Transit' });
  await transit.press('Home');
  await expect(chart.locator('[data-out="true"]').first()).toContainText('Out on transit');
  if (shots) await page.screenshot({ path: `${shots}/load-light.png` });
  expect(app.errors).toEqual([]);
});
