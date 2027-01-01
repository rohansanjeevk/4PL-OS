// The long horizon, IBP part 6 (#718): practice figures, the quarters with their gaps, a version signed by its approver.
import { test, expect } from './fixtures';

test('plan the long horizon in practice and sign a version', async ({ app }) => {
  const { page } = app;
  await app.open();
  await page.getByRole('button', { name: 'Generate 100 simulated shipments' }).click();
  await expect(page.locator('main h1').first()).toBeVisible();
  await page.evaluate(() => (location.hash = 'analytics'));
  const main = page.locator('main');
  await expect(main.getByRole('button', { name: 'Dashboard', exact: true })).toBeVisible();
  const tab = main.getByRole('button', { name: 'Long horizon', exact: true });
  if (!(await tab.isVisible())) await main.getByRole('button', { name: /^More \(/ }).click();
  await tab.click();
  const panel = main.getByRole('region', { name: 'Long horizon' });
  await expect(panel.getByRole('heading', { name: /Long horizon: 24 to 36 months/ })).toBeVisible();
  const quarters = panel.getByRole('table', { name: 'Plan by quarter' });
  // the plan starts next month: 12 quarters when that opens a quarter, otherwise one more, the first and last in part
  const part = (new Date().getUTCMonth() + 1) % 3 ? 1 : 0;
  await expect(quarters.locator('tbody tr')).toHaveCount(12 + part);
  await panel.getByLabel('Horizon', { exact: true }).selectOption('24');
  await expect(quarters.locator('tbody tr')).toHaveCount(8 + part);
  await panel.getByRole('button', { name: 'Add practice long-horizon figures' }).click();
  await expect(panel.getByText(/Practice figures added \(simulated\)/)).toBeVisible();
  await expect(panel.getByText(/Sortation at the main DC \(practice\)/)).toBeVisible();
  await expect(panel.getByText(/simulated, not a forecast of real business/)).toBeVisible();
  await expect(quarters.getByText(/^(short|at risk|enough)/).first()).toBeVisible();
  await panel.getByLabel('Scenario', { exact: true }).selectOption('no investments');
  await expect(panel.getByText(/Capacity investments \(0 in this scenario\)/)).toBeVisible();
  await panel.getByLabel('Scenario', { exact: true }).selectOption('base');
  await panel.getByPlaceholder('Version name').fill('Practice plan');
  await panel.getByRole('button', { name: 'Save version' }).click();
  const version = panel.getByRole('article').filter({ hasText: 'Practice plan' });
  await expect(version).toContainText('awaiting sign-off');
  await expect(version).toContainText('(simulated)');
  await version.getByRole('button', { name: 'Sign off' }).click();
  await expect(version).toContainText('signed by');
  await expect(panel.getByText(/In force: Practice plan/)).toBeVisible();
  expect(app.errors).toEqual([]);
});
