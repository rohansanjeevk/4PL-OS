import { test, expect, loadDemo } from './fixtures';

test('the warehouse practice view explains an unknown pallet need without creating an order', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('network');
  await page.getByRole('button', { name: 'Warehouse for customers', exact: true }).or(page.getByRole('tab', { name: 'Warehouse for customers' })).first().click();
  const view = page.getByLabel('Warehouse for customers');
  await view.getByRole('button', { name: 'Load the practice warehouse' }).click();
  await expect(view).toContainText('Practice warehouse: made-up customers', { timeout: 30_000 });
  const example = view.getByTestId('practice-pick-unknown-example');
  await example.getByText('See a made-up unknown pallet-need example').click();
  await expect(example).toContainText('simulated, not a recorded order');
  await expect(example).toContainText('EXAMPLE-ORDER');
  await expect(example).toContainText('EXAMPLE-UNKNOWN');
  await expect(example).toContainText('not a shortage or an availability claim');
  await expect(view.getByTestId('wms-pick').filter({ hasText: 'EXAMPLE-ORDER' })).toHaveCount(0);
  await view.getByRole('button', { name: 'Kiran Foods (practice)', exact: true }).click();
  await expect(example).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
