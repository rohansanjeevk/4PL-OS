// Cost to serve (#123): with sample rate cards and client rates in place, the roll-up shows contribution and margin.
import { test, expect, loadDemo } from './fixtures';

test('cost to serve rolls delivered shipments up by client and lane', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('audit');
  await page.getByRole('button', { name: /^Rate cards/ }).click();
  await page.getByRole('button', { name: 'Publish rate cards from current market quotes' }).click();
  await page.getByRole('button', { name: 'Client billing' }).click();
  await page.getByRole('button', { name: 'Use sample client rates' }).click();
  await app.open('analytics');
  await page.getByRole('button', { name: '90 days' }).click();
  await page.getByRole('button', { name: 'Cost to serve' }).click();
  await expect(page.getByTestId('serve-total')).toContainText(/shipments priced on both sides/);
  const table = page.getByRole('table', { name: 'Cost to serve by group' });
  await expect(table).toContainText('Margin (middle half)');
  await expect(table.locator('tbody tr')).not.toHaveCount(0);
  await page.getByRole('group', { name: 'Group by' }).getByRole('button', { name: 'By lane' }).click();
  await expect(table).toContainText('→');
  await expect(page.getByText('Internal: never shown to a client')).toBeVisible();
  expect(app.errors).toEqual([]);
});
