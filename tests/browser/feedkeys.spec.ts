// Feed keys (#191) need the standalone app signed in to Supabase as an admin. The Claude artifact has no Supabase,
// so its team settings show no feed keys and no way to make one.
import { test, expect, loadDemo } from './fixtures';

test('the artifact build offers no feed keys', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'data'));
  const main = page.locator('main');
  await expect(main.getByRole('region', { name: 'Roles' })).toBeVisible();
  await expect(main.getByRole('region', { name: 'Feed keys' })).toHaveCount(0);
  await expect(main.getByRole('button', { name: 'Make key' })).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
