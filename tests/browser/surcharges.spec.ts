// Fuel surcharge and extra charges (#387): an admin adds a fuel clause and a toll to a road rate card, and enters a
// week's diesel price by hand. The sandbox comes with sample cards and diesel prices (#430): Indian road cards
// already carry a clause, so the clause is added to the one US road card. The checks against invoices are in
// tests/logic/surchargetest.ts and tests/logic/samplecardtest.ts.
import { test, expect, loadDemo, sampleRateCards } from './fixtures';

test('a road rate card takes a fuel clause and extras, and diesel prices are entered by week', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('audit');
  await page.getByRole('button', { name: /^Rate cards/ }).click();
  await sampleRateCards(page);
  await expect(page.locator('tbody tr').filter({ hasText: 'Fuel clause' }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/from sample data: made-up rates/).first()).toBeVisible();
  const road = page.locator('tbody tr').filter({ hasText: 'New York JFK → Newark consignee' }).first();
  await expect(road).toBeVisible();
  await road.getByRole('button', { name: 'Edit' }).click();
  await page.getByRole('button', { name: 'Add a fuel clause' }).click();
  await page.getByLabel('Add an extra charge').selectOption({ label: 'Toll' });
  await page.getByLabel('Toll rate').fill('3500');
  await page.getByRole('button', { name: /^Publish v\d+$/ }).click();
  await expect(road).toContainText('Fuel clause: +0.5% per ₹1/L above ₹90/L');
  await expect(road).toContainText(/Toll ₹3,500 per shipment/);

  await page.getByRole('button', { name: 'Diesel prices' }).click();
  await expect(page.getByText(/\d+ rate cards set their fuel surcharge from these prices/)).toBeVisible();
  // the sample prices: one for this week and each of the past 26
  await expect(page.getByRole('heading', { name: /^Diesel is ₹[\d.]+ a litre this week$/ })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('table', { name: 'Diesel prices by week' })).toContainText('Sample prices (sandbox, made up)');
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  await page.getByLabel('A day in the week').fill(today);
  await page.getByLabel('Diesel ₹ per litre').fill('92.40');
  await page.getByRole('button', { name: 'Save the price' }).click();
  await expect(page.getByRole('heading', { name: 'Diesel is ₹92.40 a litre this week' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Diesel prices by week' })).toContainText('92.40');
  await page.getByRole('button', { name: 'Import from a sheet' }).click();
  await expect(page.getByRole('radio', { name: 'Diesel prices' })).toBeVisible();
  expect(app.errors).toEqual([]);
});
