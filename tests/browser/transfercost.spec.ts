// Stock moves weighed by cost (#421): on sample stock, each item at risk shows doing nothing, an expedited
// replenishment and any transfer with its expected cost and range, and the settings say how moves are weighed.
import { test, expect, loadDemo } from './fixtures';

test('stock moves weighed by cost: the comparison and its settings', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('orders');
  await page.getByRole('button', { name: 'Stock by site' }).click();
  const view = page.getByLabel('Stock by site');
  await view.getByRole('button', { name: 'Use sample stock records' }).click();
  await expect(page.getByTestId('inv-summary')).toContainText(/[1-9]\d* items at [1-9]\d* sites/, { timeout: 30_000 });
  const weighed = page.getByTestId('inv-weighed');
  await expect(weighed).toContainText(/items? at risk of running short in the next 14 days weighed by cost/);
  await weighed.locator('summary').click();
  await expect(weighed).toContainText('Do nothing');
  await expect(weighed).toContainText('Expedited replenishment');
  await expect(weighed).toContainText(/₹[\d,]+ \(₹[\d,]+ to ₹[\d,]+\)/);
  await expect(weighed).toContainText('assumed, nothing entered');
  const settings = page.getByTestId('inv-move-settings');
  await settings.locator('summary').click();
  await expect(settings.getByLabel('Suggest moves')).toHaveValue('cost');
  await expect(settings).toContainText('a sending site keeps 30 days of its own use');
  await settings.getByLabel('Margin lost a unit short, ₹').fill('-5');
  await settings.getByRole('button', { name: 'Save costs' }).click();
  await expect(settings).toContainText('cannot be negative');
  expect(app.errors).toEqual([]);
});
