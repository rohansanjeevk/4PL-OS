// Labour planning (#176): two weeks of shifts with people needed against planned, and a day's plan entered.
import { test, expect, loadDemo } from './fixtures';

test('labour plan: shifts needed against planned, and a day entered', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('network');
  await page.getByRole('button', { name: 'Warehouse twin', exact: true }).click();
  await page.locator('[aria-label="Warehouse twin"].scroll-y').getByRole('button', { name: 'Use sample layouts' }).click();
  await expect(page.getByTestId('wh-base')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('tab', { name: 'Labour plan' }).click();
  const view = page.getByLabel('Labour plan', { exact: true });
  await expect(page.getByTestId('labour-summary')).toContainText(/\d+ of 28 shifts short at the middle volume/);
  await expect(view).toContainText('An estimate.');
  const shifts = page.getByRole('table', { name: 'Shifts' });
  await expect(shifts.getByText('roster').first()).toBeVisible();
  await shifts.getByRole('row').nth(1).getByRole('button').click();
  await view.getByRole('button', { name: 'Set to needed' }).click();
  await view.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(shifts.getByRole('row').nth(1)).toContainText('entered');
  await expect(shifts.getByRole('row').nth(1)).toContainText(/\+?0|\+\d/);
  expect(app.errors).toEqual([]);
});
