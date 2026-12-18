// Inventory across sites (#127): sample stock gives positions with days of cover, a suggestion is approved by
// a person and stays on order until it is recorded as moved, and site capacity is shown.
import { test, expect, loadDemo } from './fixtures';

test('stock by site: cover, a suggestion approved and recorded as moved, capacity', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('orders');
  await page.getByRole('button', { name: 'Stock by site' }).click();
  const view = page.getByLabel('Stock by site');
  await view.getByRole('button', { name: 'Use sample stock records' }).click();
  await expect(page.getByTestId('inv-summary')).toContainText(/[1-9]\d* items at [1-9]\d* sites/, { timeout: 30_000 });
  await expect(view).toContainText('the counts, dispatches and capacities are sample records');
  const impact = view.locator('details').filter({ hasText: 'Shipment dependencies' }).last();
  await impact.locator('summary').first().click();
  await expect(impact).toContainText('Simulated delay');
  await impact.getByLabel('Extra delay').fill('-1');
  await expect(impact).toContainText('Enter a delay');
  await impact.getByLabel('Extra delay').fill('72');
  await expect(impact).toContainText('with delay');
  await impact.locator('summary').first().click();
  const positions = page.getByRole('table', { name: 'Stock positions' });
  await expect(positions).toContainText(/counted \d+ \w+/);
  await expect(positions).toContainText(/over 4 weeks/);
  const ideas = page.getByRole('table', { name: 'Suggestions' });
  await expect(ideas).toContainText(/Transfer|Replenish/);
  await ideas.getByRole('button', { name: 'Approve' }).first().click();
  await expect(view).toContainText('Nothing is ordered or moved from here');
  const action = page.getByTestId('inv-action').first();
  await expect(action).toContainText('On order until it is recorded as moved');
  await action.getByRole('button', { name: 'Record as moved' }).click();
  await expect(page.getByTestId('inv-action')).toHaveCount(0);
  await expect(page.getByRole('table', { name: 'Site capacity' })).toContainText(/\d+%/);
  await expect(page.getByRole('table', { name: 'Site capacity' })).toContainText('(estimate)');
  expect(app.errors).toEqual([]);
});
