// Prediction quality: carriers' estimates and the OS's predicted delivery are scored the same way, and the
// twin's ranges can be checked against what was delivered.
import { test, expect } from './fixtures';

test('prediction quality board', async ({ app }) => {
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
  await main.getByRole('button', { name: '90 days' }).click();
  await main.getByRole('button', { name: 'Prediction quality' }).click();
  await expect(main).toContainText('How good the estimates have been');
  const table = main.getByRole('table', { name: 'Estimate quality by source' });
  await expect(table).toContainText('This OS, 3 days ahead');
  await expect(table).toContainText(/Maersk|Hapag|CMA|Ocean Network|Emirates|Lufthansa|Air India/);
  await expect(main.getByRole('img', { name: /Median estimate error by source/ })).toBeVisible();
  await main.getByRole('button', { name: 'Check the twin’s ranges' }).click();
  await expect(main.getByRole('table', { name: 'Twin range check' })).toContainText('90% likely by', { timeout: 30_000 });
  expect(app.errors).toEqual([]);
});
