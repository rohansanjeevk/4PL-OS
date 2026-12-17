// Alert settings (#160) need the standalone app signed in to Supabase. The Claude artifact shows the team
// settings without an Alerts section and offers no place to paste a webhook address.
import { test, expect, loadDemo } from './fixtures';

test('the artifact build offers no alert settings', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'data'));
  const main = page.locator('main');
  await expect(main.getByRole('region', { name: 'Roles' })).toBeVisible();
  await expect(main.getByRole('region', { name: 'Alerts' })).toHaveCount(0);
  await expect(main.getByLabel('Slack webhook address')).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
