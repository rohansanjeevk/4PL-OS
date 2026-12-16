// What-if network change (#102): pick a lane and an alternative, see both options from history and the month
// before and after; moving nothing changes nothing.
import { test, expect, loadDemo } from './fixtures';

test('a network change compares two options from delivered history', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('twin');
  await page.getByRole('tab', { name: 'Network change' }).click();
  const opts = page.getByRole('table', { name: 'The two options' });
  await expect(opts).toContainText('Now:');
  await expect(opts).toContainText('Alternative:');
  const month = page.getByRole('table', { name: 'A month, before and after' });
  await expect(month).toContainText('Moving 30%');
  await page.getByLabel('Share to move').fill('0');
  await expect(month.locator('tr').last()).toContainText('none');
  await expect(page.getByText(/never added together/)).toBeVisible();
  expect(app.errors).toEqual([]);
});
