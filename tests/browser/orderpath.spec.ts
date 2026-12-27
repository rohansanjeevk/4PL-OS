import { test, expect, loadDemo } from './fixtures';

test('an order shows its simulated path and the next step', async ({ app }) => {
  await loadDemo(app);
  await app.open('orders');
  const main = app.page.locator('main');
  const generate = main.getByRole('button', { name: 'Generate 12 sample orders' });
  await expect(generate).toBeVisible();
  await generate.click();
  const path = main.getByTestId('order-path').first();
  await expect(path).toBeVisible();
  await expect(path).toContainText('Simulated');
  await expect(path).toContainText('Ordered');
  await expect(path).toContainText('Paid');
  await expect(path).toContainText('Plan this order into a load');
  expect(app.errors).toEqual([]);
});
