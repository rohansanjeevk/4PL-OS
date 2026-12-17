// Forecast and space (#122): practice allocations on the busiest lanes, weeks with forecast and space, a split agreed.
import { test, expect, loadDemo } from './fixtures';

test('forecast, space held and a suggested split on a lane', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('orders');
  await page.getByRole('button', { name: 'Forecast & space' }).click();
  await expect(page.getByTestId('alloc-summary')).toBeVisible();
  await page.getByRole('button', { name: 'Add practice allocations' }).click();
  const weeks = page.getByRole('table', { name: 'Weeks on the lane' });
  await expect(weeks).toContainText('this week');
  await expect(weeks).toContainText(/min \d+/);
  await expect(page.getByRole('region', { name: 'Allocations on the lane' })).toContainText('Practice allocation (simulated)');
  await expect(page.getByTestId('alloc-summary')).toContainText('Penalties incurred over the last 8 weeks');
  const agree = weeks.getByRole('button', { name: 'Agree this split' }).first();
  if (await agree.count()) {
    await agree.click();
    await expect(weeks).toContainText('Split agreed by');
  }
  expect(app.errors).toEqual([]);
});
