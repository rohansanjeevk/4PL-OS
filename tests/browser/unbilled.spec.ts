import { test, expect, loadDemo } from './fixtures';

test('a delivered unbilled shipment points to the place to fix its price', async ({ app }) => {
  await loadDemo(app);
  await app.open('audit');
  const main = app.page.locator('main');
  await main.getByRole('button', { name: /^Client billing/ }).click();
  const queue = main.getByRole('region', { name: 'Delivered, not yet billed' });
  await expect(queue).toContainText('Simulated shipments');
  const price = queue.getByRole('button', { name: 'Open client rates' }).first();
  await expect(price).toBeVisible();
  await price.click();
  await expect(main.getByRole('heading', { name: 'Client rates', exact: true })).toBeInViewport();
  expect(app.errors).toEqual([]);
});
