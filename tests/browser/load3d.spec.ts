// True 3D loading (#178): the Loading tab shows the 3D plan beside the column plan, says which to load by, and
// the planner can step through the loading order and read the loading sheet. The 3D view loads in the artifact.
import { test, expect } from './fixtures';

test('the loading tab shows a 3D plan with a loading sheet and steps', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await app.open('orders');
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Generate 12 sample orders' }).click();
  await expect(main.locator('tbody tr').first()).toBeVisible();
  for (let i = 0; i < 2; i++) await main.getByRole('button', { name: '+ 10 sample orders' }).click();

  await main.getByRole('button', { name: 'Loading', exact: true }).click();
  const loads = main.getByRole('complementary', { name: 'Loads to pack' });
  // a group that packs into a container or truck (air has no 3D plan)
  await loads.getByRole('button').filter({ hasText: /20GP|40GP|40HC|Tata|SXL|MXL|trailer/ }).first().click();

  const d3 = main.getByTestId('load-3d');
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
