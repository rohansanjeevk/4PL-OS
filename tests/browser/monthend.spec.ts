// Month-end forecast: tiles with a landing value and range, a chart of measured and forecast deliveries,
// and a forecast kept as an event.
import { test, expect } from './fixtures';

test('month-end forecast shown with its range, and kept', async ({ app }) => {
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
  await page.evaluate(() => (location.hash = 'analytics'));
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Month end' }).click();
  await expect(main).toContainText('where the month is landing');
  await expect(main).toContainText(/On-time rate, landing at\s*\d+%/);
  await expect(main).toContainText(/likely \d+% to \d+%|likely \d+%/);
  await expect(main).toContainText('Freight cost (internal)');
  await expect(main.getByRole('img', { name: 'Cumulative deliveries this month with forecast range' })).toBeVisible();
  await expect(main).toContainText('pessimistic');
  await main.getByRole('button', { name: 'Keep this forecast' }).click();
  await expect(main.getByRole('table', { name: 'Forecasts kept' })).toContainText('month not over');
  expect(app.errors).toEqual([]);
});
