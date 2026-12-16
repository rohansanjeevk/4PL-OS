// Cost of lateness: penalties per client and stock-out costs per site are entered with their source, open
// shipments then use their own costs, and a cleared entry falls back to the flat assumption.
import { test, expect, loadDemo } from './fixtures';

test('cost of lateness entered per client and site', async ({ app }) => {
  const { page } = app;
  await loadDemo(app);
  const main = page.locator('main');
  await page.evaluate(() => (location.hash = 'data'));
  await expect(main).toContainText('Cost of lateness');
  await expect(main).toContainText(/Now 0 of \d+ open shipments use their own costs/);
  await main.getByRole('button', { name: 'Edit costs' }).click();
  const clients = main.getByRole('table', { name: 'Client late-delivery penalties' });
  const row = clients.locator('tbody tr').first();
  const label = (await row.locator('td').first().innerText()).trim();
  await row.getByLabel(`${label} perDay`).fill('12000');
  await row.getByLabel(`${label} perLate`).fill('30000');
  await row.getByLabel(`${label} source`).fill('Contract clause 9');
  await row.getByRole('button', { name: 'Save' }).click();
  const sites = main.getByRole('table', { name: 'Site stock-out and stoppage costs' });
  await sites.locator('tbody tr').first().locator('input').first().fill('1500');
  await sites.locator('tbody tr').first().getByRole('button', { name: 'Save' }).click();
  await main.getByRole('button', { name: 'Done' }).click();
  await expect(row).toContainText('₹12,000');
  await expect(row).toContainText('Contract clause 9');
  await expect(main).toContainText(/Now [1-9]\d* of \d+ open shipments use their own costs/);
  await main.getByRole('button', { name: 'Edit costs' }).click();
  await row.getByRole('button', { name: 'Clear' }).click();
  await main.getByRole('button', { name: 'Done' }).click();
  await expect(row).toContainText('nothing set');
  await page.evaluate(() => (location.hash = 'twin'));
  await main.getByRole('tab', { name: 'Stress test' }).click();
  await expect(main).toContainText("each shipment's own cost of lateness");
  expect(app.errors).toEqual([]);
});
