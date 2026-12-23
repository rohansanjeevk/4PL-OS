// True 3D loading (#178): the Loading tab shows the 3D plan beside the column plan, says which to load by, and
// the planner can step through the loading order and read the loading sheet. The 3D view loads in the artifact.
import { test, expect, WITH_3D } from './fixtures';

test.use(WITH_3D);

test('the loading tab shows a 3D plan with a loading sheet and steps', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await app.open('orders');
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Generate 12 sample orders' }).click();
  await expect(main.locator('tbody tr').first()).toBeVisible();
  for (let i = 0; i < 2; i++) await main.getByRole('button', { name: '+ 10 sample orders' }).click();
  // all 32 orders in before the groups are read, so they do not re-form after a click
  const orderList = main.locator('table').filter({ has: page.getByRole('columnheader', { name: 'Required by' }) });
  await expect(orderList.locator('tbody tr')).toHaveCount(32, { timeout: 30_000 });

  await main.getByRole('button', { name: 'Loading', exact: true }).click();
  const loads = main.getByRole('complementary', { name: 'Loads to pack' });
  // a group that packs into a container or truck (air has no 3D plan). The sample is random, and a group of more
  // than 2,000 packages gets no 3D plan by design, so try the groups in turn until one has one
  const picks = loads.getByRole('button').filter({ hasText: /20GP|40GP|40HC|Tata|SXL|MXL|trailer/ });
  await expect(picks.first()).toBeVisible();
  const n = await picks.count();
  const plan = main.getByRole('region', { name: '3D loading plan' });
  const d3 = main.getByTestId('load-3d');
  let has3d = false;
  for (let i = 0; i < n && !has3d; i++) {
    await picks.nth(i).click();
    await expect(picks.nth(i)).toHaveAttribute('aria-pressed', 'true');
    await expect(main.getByTestId('loading-plan')).toBeVisible();
    await expect(plan).toBeVisible();
    has3d = (await d3.count()) > 0;
    if (!has3d) await expect(plan).toContainText('more than the 3D planner takes');
  }
  expect(has3d, 'a group with a 3D plan').toBe(true);
  await expect(d3).toBeVisible();
  const compare = d3.getByRole('table', { name: '3D plan against the column plan' });
  await expect(compare).toContainText('3D, with handling rules');
  await expect(compare).toContainText('Columns');
  await expect(d3.getByTestId('load-3d-choice')).toContainText(/Load by the (3D|column) plan/);
  await expect(d3).toContainText('Handling rules for the demo SKUs');

  // the view or its plain fallback, never an error
  await expect(d3.getByTestId('load-3d-view').or(d3.getByTestId('load-3d-nogl'))).toBeVisible();

  // stepping through the loading order
  const sheet = d3.getByRole('table', { name: 'Loading sheet' });
  await expect(sheet.locator('tbody tr').first()).toBeVisible();
  const rows = await sheet.locator('tbody tr').count();
  await expect(d3.getByTestId('load-3d-step')).toHaveText(`${rows} of ${rows}`);
  await d3.getByRole('slider', { name: 'Loading step' }).fill('1');
  await expect(d3.getByTestId('load-3d-step')).toHaveText(`1 of ${rows}`);
  await expect(d3.getByTestId('load-3d-current')).toContainText('Step 1:');
  if (rows > 1) {
    await d3.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(d3.getByTestId('load-3d-step')).toHaveText(`2 of ${rows}`);
  }
  await expect(d3.getByRole('button', { name: 'Print loading sheet' })).toBeVisible();
  expect(app.errors).toEqual([]);
});
