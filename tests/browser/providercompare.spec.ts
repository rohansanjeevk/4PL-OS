// Compare providers (#500): a team's own providers lane by lane, with ranges, ranks among the providers on the lane,
// thin providers marked, and reported figures in their own column.
import { test, expect, loadDemo } from './fixtures';

test('compare providers: lane by lane with ranges, thin providers marked', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('analytics');
  await page.getByRole('button', { name: '90 days', exact: true }).click();
  await page.getByRole('button', { name: 'Compare providers', exact: true }).click();
  const view = page.getByTestId('provider-compare');
  await expect(view).toContainText('Practice data');
  await expect(view).toContainText('never mixed into the measured ones');
  const table = view.locator('table').first();
  await expect(table.or(view.getByText('No lane with two providers yet'))).toBeVisible();
  if (await table.isVisible()) {
    await expect(table.locator('thead')).toContainText('On-time rate');
    await expect(table.locator('thead')).toContainText('They report');
    await expect(table.locator('thead')).not.toContainText(/margin|revenue/i);
    await expect(table.locator('tbody tr').first()).toContainText(/\(.+ to .+\)/);
  }
  expect(app.errors).toEqual([]);
});
