// Value delivered (ported from smoke21.py): overbilling measured from simulated invoices, the estimate kept
// beside it, hours saved moving with the stated minutes, and a client filter.
import { test, expect, loadDemo } from './fixtures';

test('value delivered from invoices and stated minutes', async ({ app }) => {
  const { page } = app;
  await loadDemo(app);
  const main = page.locator('main');
  await page.evaluate(() => (location.hash = 'analytics'));
  await main.getByRole('button', { name: 'Value delivered' }).click();
  await expect(main.locator('h2').first()).toContainText('No overbilling was found');
  await page.evaluate(() => (location.hash = 'audit'));
  await main.getByRole('button', { name: 'Publish rate cards from current market quotes' }).first().click();
  await main.getByRole('button', { name: 'Simulate carrier invoices' }).click();
  await expect(main.locator('tbody tr').first()).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() => (location.hash = 'analytics'));
  await main.getByRole('button', { name: 'Value delivered' }).click();
  await expect(main.locator('h2').first()).toContainText('Freight audit caught');
  await expect(main).toContainText('never added together');
  await expect(main).toContainText('Sandbox: the invoices, plans and shipments behind these figures are simulated');
  const hours = main.locator('.grid').first();
  const h0 = await hours.innerText();
  await main.locator('section').getByRole('button').filter({ hasText: 'Manual work replaced' }).click();
  await main.getByLabel('Minutes to check one invoice').fill('30');
  await expect.poll(async () => hours.innerText()).not.toBe(h0);
  await main.getByLabel('Client', { exact: true }).selectOption({ index: 1 });
  await expect(main.locator('h2').first()).toBeVisible();
  expect(app.errors).toEqual([]);
});
