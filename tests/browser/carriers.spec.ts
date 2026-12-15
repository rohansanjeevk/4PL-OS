// Carrier scorecards: scores by mode from visible parts, adjustable weights, the records behind a part,
// and a suggested split by lane once rate cards exist. The sandbox says carrier figures are simulated.
import { test, expect } from './fixtures';

test('carrier scorecards, weights, evidence and split', async ({ app }) => {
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
  await page.evaluate(() => (location.hash = 'audit'));
  await main.getByRole('button', { name: 'Publish rate cards from current market quotes' }).first().click();
  await page.evaluate(() => (location.hash = 'analytics'));
  await main.getByRole('button', { name: '90 days' }).click();
  await main.getByRole('button', { name: 'Carriers' }).click();
  await expect(main).toContainText('Practice data: carrier figures');
  const ocean = main.getByRole('table', { name: 'Ocean carrier scores' });
  const firstScore = await ocean.locator('tbody tr').first().locator('td').nth(1).innerText();
  await main.getByLabel('Weight of On time').fill('0');
  await main.getByLabel('Weight of Emissions').fill('50');
  await expect.poll(async () => ocean.locator('tbody tr').first().locator('td').nth(1).innerText()).not.toBe(firstScore);
  await ocean.locator('tbody tr').first().locator('td').first().click();
  await expect(ocean).toContainText('Honest ETAs');
  await expect(main).toContainText('Suggested split by lane');
  await ocean.getByRole('button', { name: /open the \d+ shipments/ }).first().click();
  await expect(main.locator('tbody tr').first()).toBeVisible();
  expect(app.errors).toEqual([]);
});
