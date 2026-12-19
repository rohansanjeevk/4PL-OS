// Fuel surcharge and extra charges (#387): an admin adds a fuel clause and a toll to a road rate card, and enters a
// week's diesel price by hand. The checks against invoices are in tests/logic/surchargetest.ts.
import { test, expect, loadDemo } from './fixtures';

test('a road rate card takes a fuel clause and extras, and diesel prices are entered by week', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('audit');
  await page.getByRole('button', { name: /^Rate cards/ }).click();
  await page.getByRole('button', { name: 'Publish rate cards from current market quotes' }).click();
  const road = page.locator('tbody tr').filter({ hasText: 'Road' }).first();
  await expect(road).toBeVisible({ timeout: 30_000 });
  await road.getByRole('button', { name: 'Edit' }).click();
  await page.getByRole('button', { name: 'Add a fuel clause' }).click();
  await page.getByLabel('Add an extra charge').selectOption({ label: 'Toll' });
  await page.getByLabel('Toll rate').fill('3500');
  await page.getByRole('button', { name: /^Publish v\d+$/ }).click();
  await expect(road).toContainText('Fuel clause: +0.5% per ₹1/L above ₹90/L');
  await expect(road).toContainText(/Toll ₹3,500 per shipment/);

  await page.getByRole('button', { name: 'Diesel prices' }).click();
  await expect(page.getByText('1 rate card has a fuel clause.', { exact: false })).toBeVisible();
  await expect(page.getByText('No price for this week yet.')).toBeVisible();
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  await page.getByLabel('A day in the week').fill(today);
  await page.getByLabel('Diesel ₹ per litre').fill('92.40');
  await page.getByRole('button', { name: 'Save the price' }).click();
  await expect(page.getByText('This week: ₹92.4 per litre.')).toBeVisible();
  await expect(page.getByRole('table', { name: 'Diesel prices by week' })).toContainText('92.40');
  await page.getByRole('button', { name: 'Import from a sheet' }).click();
  await expect(page.getByRole('radio', { name: 'Diesel prices' })).toBeVisible();
  expect(app.errors).toEqual([]);
});
