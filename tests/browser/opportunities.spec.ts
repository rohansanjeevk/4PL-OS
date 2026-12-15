// Opportunity finder: with rate cards published, savings are listed with their service risk, assumption
// and the shipments behind them, ranked by INR or CO2e.
import { test, expect } from './fixtures';

test('opportunities ranked with risk and assumption', async ({ app }) => {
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
  await page.evaluate(() => (location.hash = 'analytics'));
  await main.getByRole('button', { name: 'Opportunities' }).click();
  await expect(main).toContainText('No rate cards yet');
  await page.evaluate(() => (location.hash = 'audit'));
  await main.getByRole('button', { name: 'Publish rate cards from current market quotes' }).first().click();
  await page.evaluate(() => (location.hash = 'analytics'));
  await main.getByRole('button', { name: '90 days' }).click();
  await main.getByRole('button', { name: 'Opportunities' }).click();
  const list = main.getByRole('list', { name: 'Opportunities' });
  await expect(list.locator('li').first()).toContainText('Assumes:');
  await expect(list.locator('li').first()).toContainText(/Service (likely better|possibly better|about the same|possibly worse|likely worse|unknown)/);
  await expect(main).toContainText('not added up');
  await main.getByRole('button', { name: 'By CO2e' }).click();
  await list.locator('li').first().getByRole('button', { name: /Open the \d+ shipments behind it/ }).click();
  await expect(main.locator('tbody tr').first()).toBeVisible();
  expect(app.errors).toEqual([]);
});
