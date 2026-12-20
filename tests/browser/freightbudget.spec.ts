// Freight budget against actual (#496): an admin sets a month's budget; the table shows budget, actual (measured)
// and accrued (an estimate) in their own columns, with the variance and the forecast to year end beside.
import { test, expect, loadDemo } from './fixtures';

test('freight budget: set a month, see actual and accrued apart', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('analytics');
  await page.getByRole('button', { name: 'Freight budget', exact: true }).click();
  const view = page.getByTestId('freight-budget');
  await expect(view).toContainText('Practice data');
  await expect(view.getByTestId('budget-table').locator('thead')).toContainText('Accrued (estimate)');
  await view.getByRole('button', { name: /^Set the budget for/ }).click();
  await view.getByLabel('Budget in rupees').fill('1250000');
  await view.getByLabel('Budgeted shipments').fill('40');
  await view.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(view).toContainText('1 budget line saved.');
  await expect(view.getByTestId('budget-table')).toContainText('₹12,50,000');
  await expect(view.getByTestId('budget-variance').or(view.getByTestId('budget-forecast')).first()).toBeVisible();
  expect(app.errors).toEqual([]);
});
