// Branches 2 (#1381): back in the workspace, a branch is compared with things as they stand, its decisions are listed as
// a person would read them, and a chosen one comes back as a proposal through the command a person uses: here a load,
// planned in the branch from an order the workspace has too, comes back planned with no carrier yet.
import { test, expect } from './fixtures';

test('compare a branch and bring a decision back', async ({ app }) => {
  const { page } = app;
  test.setTimeout(150_000);
  await app.open();
  const main = page.locator('main');
  await page.getByRole('button', { name: 'Generate 100 simulated shipments' }).click();
  await expect(main.getByText('Active shipments', { exact: true })).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => localStorage.setItem('fourpl.autoSim', '0'));
  // orders in the workspace, before the branch is made, so the branch and the workspace share them
  await page.evaluate(() => (location.hash = 'orders'));
  await page.reload();
  if (!(await main.locator('tbody input[type=checkbox]').count())) await main.getByRole('button', { name: /sample orders/i }).first().click();
  await expect(main.locator('tbody input[type=checkbox]').first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1000);

  await page.getByRole('button', { name: 'Branches' }).click();
  await page.getByRole('dialog', { name: 'Branches' }).getByLabel('Branch name').fill('One load');
  await page.getByRole('dialog', { name: 'Branches' }).getByRole('button', { name: 'Make the branch and open it' }).click();
  const bar = page.getByRole('status', { name: 'Working in a branch' });
  await expect(bar).toContainText('Branch: One load', { timeout: 30_000 });

  // in the branch: one order on one load
  await main.locator('tbody input[type=checkbox]').first().check({ timeout: 30_000 });
  await main.getByRole('button', { name: /^Plan load/ }).click();
  const plan = page.getByRole('dialog');
  await plan.getByRole('button', { name: 'Plan load' }).click();
  await expect(plan).toHaveCount(0);
  await page.waitForTimeout(800);

  // back in the workspace: compare, and bring the load back
  await bar.getByRole('button', { name: 'Back to Sandbox' }).click();
  await expect(bar).toHaveCount(0, { timeout: 30_000 });
  await page.getByRole('button', { name: 'Branches' }).click();
  await page.getByRole('list', { name: 'Branches in this browser' }).getByRole('button', { name: 'Compare' }).click();
  const cmp = page.getByRole('dialog', { name: 'Compare and bring back' });
  await expect(cmp.getByTestId('compare-first')).not.toBeEmpty();
  await expect(cmp).toContainText('On-time rate');
  await expect(cmp).toContainText('(internal)');
  // the shipments still open, played on the same draws in both (#1493): a forecast, said to be simulated
  await cmp.getByRole('button', { name: 'Play 200 futures' }).click();
  const fut = cmp.getByTestId('futures');
  await expect(fut).toContainText('Late deliveries expected', { timeout: 30_000 });
  await expect(fut).toContainText('in 8 of 10 futures');
  await expect(fut).toContainText('200 simulated futures');
  await expect(fut).toContainText('(estimate)');
  const pick = cmp.getByRole('checkbox', { name: /^Bring back: Put 1 order on one load/ });
  await expect(pick).toBeEnabled();
  await pick.check();
  await cmp.getByRole('button', { name: 'Bring back the chosen decisions' }).click();
  await expect(cmp).toContainText('with no carrier yet: a person tenders and books it');
  // brought back once: it cannot be picked again
  await expect(pick).toBeDisabled();
  expect(app.errors).toEqual([]);
});
