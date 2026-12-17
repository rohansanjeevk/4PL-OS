// Stock and transport cost per lane (#182): each lane shows its modes with transit spread, the safety stock that
// spread needs and the cost of holding it; the value of a unit is an entered assumption, saved per client.
import { test, expect, loadDemo } from './fixtures';

test('stock and transport cost: safety stock, holding cost on an entered value, assumptions saved', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('orders');
  await page.getByRole('button', { name: 'Stock and transport cost' }).click();
  const view = page.getByTestId('lane-cost');
  await expect(view).toContainText('Practice data: the deliveries behind these figures are simulated.');
  await expect(view).toContainText('Nothing entered yet: defaults shown.');
  const rows = page.getByTestId('lane-option');
  await expect(rows.first()).toBeVisible({ timeout: 30_000 });
  await expect(view.getByRole('columnheader', { name: 'Holding a year (est.)' }).first()).toBeVisible();
  await expect(view.getByRole('columnheader', { name: 'Contract cost a shipment (measured)' }).first()).toBeVisible();
  // without a unit value the stock is counted but not costed
  await expect(view).toContainText('Enter the value of a unit to cost the stock.');
  await expect(view).toContainText(/\d[\d,]* units/);
  await view.getByLabel('Value of a unit').fill('25000');
  await expect(view).not.toContainText('Enter the value of a unit to cost the stock.');
  // holding a year is now costed on at least one option
  await expect.poll(async () => (await rows.locator('td:nth-child(9)').allInnerTexts()).some((t) => t.includes('₹'))).toBe(true);
  await view.getByLabel('Service level').fill('100');
  await expect(view).toContainText('The service level must be between 50% and 99.9%.');
  await expect(view.getByRole('button', { name: 'Save assumptions' })).toBeDisabled();
  await view.getByLabel('Service level').fill('98');
  await view.getByRole('button', { name: 'Save assumptions' }).click();
  await expect(view).toContainText(/Assumptions saved for/);
  await expect(view).toContainText(/Last set/);
  await expect(view).toContainText('98% service level');
  await expect(view).not.toContainText('NaN');
  expect(app.errors).toEqual([]);
});
