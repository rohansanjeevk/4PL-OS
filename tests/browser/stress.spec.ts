// The stress test runs the scenario library through the twin against the demo book, says plainly that it
// is a simulation, states each scenario's parameters, and shows who is hit by client and lane. Stock at
// risk on the tower reads order lines against need-by dates (slice 18).
import { test, expect } from './fixtures';

test('stress test and stock at risk on the demo book', async ({ app }) => {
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
  const main = page.locator('main');

  // stock at risk on the tower
  await page.evaluate(() => (location.hash = 'tower'));
  const panel = main.locator('section[aria-label="Stock at risk"]');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText(/open lines on \d+ shipments/);
  await expect(panel).toContainText('simulated');

  // the stress test
  await page.evaluate(() => (location.hash = 'twin'));
  await main.getByRole('tab', { name: 'Stress test' }).click();
  await expect(main).toContainText('Every figure on this page is simulated');
  const run = main.getByRole('button', { name: /^Run all \d+ scenarios$/ });
  await expect(run).toBeEnabled({ timeout: 60_000 });
  await run.click();
  const rows = main.locator('tbody > tr[aria-selected]');
  await expect.poll(async () => (await main.locator('tbody').first().innerText()).includes('Not run yet') || (await main.getByRole('button', { name: /^Running/ }).count()) > 0, { timeout: 120_000 }).toBe(false);
  expect(await rows.count()).toBeGreaterThanOrEqual(8);
  const strike = rows.filter({ hasText: 'Nhava Sheva port strike' });
  await expect(strike).toContainText(/\+\d+\.\d/);
  await strike.click();
  const detail = main.locator('section').filter({ hasText: 'What is simulated' });
  await expect(detail).toContainText('What it assumes');
  await expect(detail).toContainText('Window');
  await expect(detail.getByRole('heading', { name: 'By client' })).toBeVisible();
  await expect(detail.getByRole('heading', { name: 'By lane' })).toBeVisible();
  // a carrier scenario offers the carriers of its mode
  await rows.filter({ hasText: 'A road carrier stops' }).click();
  await expect(main.getByLabel('Carrier that stops')).toBeVisible();
  expect(app.errors).toEqual([]);
});
