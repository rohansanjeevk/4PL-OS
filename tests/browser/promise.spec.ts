// Promise dates: a shipment in flight shows delivery dates at stated likelihoods, worded as a forecast,
// what an earlier 90% date would cost, and how such dates have held; the client report quotes them too.
import { test, expect } from './fixtures';

test('delivery dates with their likelihood, the cost of an earlier one, and how they held', async ({ app }) => {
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
  await page.evaluate(() => (location.hash = 'shipments'));
  const main = page.locator('main');
  await main.getByLabel('Status').selectOption('In transit');
  await main.locator('tbody tr').first().click();
  const sec = page.locator('aside section[aria-label="Delivery forecast"]');
  await expect(sec).toBeVisible();
  await expect(sec).toContainText('not a commitment');
  await expect(sec).toContainText('90% likely by');
  await expect(sec).toContainText('80% likely between');
  await sec.getByRole('button', { name: 'What would an earlier 90% date cost?' }).click();
  await expect(sec).toContainText(/Nothing extra|No lever still open/);
  await sec.getByRole('button', { name: /How have dates like these held/ }).click();
  await expect(sec).toContainText(/How such dates have held|Not enough shipments forecast/, { timeout: 45_000 }); // scores the last weeks' forecasts, slow on a busy machine
  await page.keyboard.press('Escape');
  await page.evaluate(() => (location.hash = 'analytics'));
  await main.getByRole('button', { name: 'Client report pack' }).click();
  await main.getByLabel('Client').selectOption({ index: 1 });
  await expect(main).toContainText('Forecast delivery');
  await expect(main).toContainText('not commitments');
  expect(app.errors).toEqual([]);
});
