import { test, expect, loadDemo } from './fixtures';

test('the practice shared-stock warning names the competing orders without priority', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('network');
  await page.getByRole('button', { name: 'Warehouse for customers', exact: true }).or(page.getByRole('tab', { name: 'Warehouse for customers' })).first().click();
  const view = page.getByLabel('Warehouse for customers');
  await view.getByRole('button', { name: 'Load the practice warehouse' }).click();
  await expect(view).toContainText('Practice warehouse: made-up customers', { timeout: 30_000 });
  const make = view.getByRole('button', { name: 'Make a pick list from a practice order for Kiran Foods (practice)', exact: true });
  for (const id of ['PRACTICE-ORDER-KIRAN-2', 'PRACTICE-ORDER-KIRAN-3', 'PRACTICE-ORDER-KIRAN-4']) {
    await make.click();
    await expect(view.getByTestId('wms-pick').filter({ hasText: id })).toBeVisible();
  }
  const warning = view.getByTestId('practice-pick-contention');
  await expect(warning).toContainText('Practice orders (alphabetical, not priority)');
  for (const id of ['PRACTICE-ORDER-KIRAN-1', 'PRACTICE-ORDER-KIRAN-2', 'PRACTICE-ORDER-KIRAN-3', 'PRACTICE-ORDER-KIRAN-4']) await expect(warning).toContainText(id);
  await expect(warning).not.toContainText('PRACTICE-ORDER-LUMEN');
  await view.getByRole('button', { name: 'Kiran Foods (practice)', exact: true }).click();
  await expect(warning).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
