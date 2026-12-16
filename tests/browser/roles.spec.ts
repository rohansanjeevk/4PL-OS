// Known gaps (#99): an admin can see the app as a contributor, who cannot change SLA thresholds, and can set
// a lane's own SLA values.
import { test, expect, loadDemo } from './fixtures';

test('roles are checked per action and a lane can have its own SLA values', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('data');
  const roles = page.getByRole('region', { name: 'Roles' });
  await expect(roles).toContainText('You are an admin');
  await expect(page.getByRole('button', { name: 'Edit thresholds' })).toBeVisible();
  await roles.getByRole('button', { name: 'See as contributor' }).click();
  await expect(page.getByRole('button', { name: /Seeing as contributor/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit thresholds' })).toHaveCount(0);
  await page.getByRole('button', { name: /back to admin/ }).click();
  await page.getByRole('button', { name: 'Edit thresholds' }).click();
  const lane = page.getByRole('region', { name: 'Lane SLA overrides' });
  await lane.getByLabel('Lane etaDriftH').fill('36');
  await lane.getByRole('button', { name: 'Save lane values' }).click();
  await expect(lane.getByRole('table')).toContainText('36h');
  expect(app.errors).toEqual([]);
});
