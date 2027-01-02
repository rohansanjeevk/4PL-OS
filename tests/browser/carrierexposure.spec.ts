import { test, expect, loadDemo } from './fixtures';

test('carrier exposure shows the current simulated book and opens its shipments', async ({ app }) => {
  const { page } = app;
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'analytics'));
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Carriers', exact: true }).click();
  const section = page.getByTestId('carrier-lane-exposure');
  await expect(section).toContainText('Current carrier exposure by lane (simulated)');
  await expect(section).toContainText('the historical date range does not');
  await expect(section).toContainText('does not establish whether backups or capacity are available');
  const table = section.getByRole('table', { name: 'Active legs by lane and carrier' });
  await expect(table).toBeVisible();
  await expect.poll(() => table.locator('tbody tr').count()).toBeGreaterThan(0);
  await table.getByRole('button', { name: 'See shipments' }).first().click();
  await expect(main.getByText('Active legs on this lane')).toBeVisible();
  await expect(main.locator('tbody tr').first()).toBeVisible();
  expect(app.errors).toEqual([]);
});
