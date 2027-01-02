import { test, expect, loadDemo } from './fixtures';

test('a simulated shipment journey offers a clearly made-up timing example', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('shipments');
  await page.getByRole('row').filter({ hasText: /In transit|At port|In customs/ }).first().click();
  const review = page.getByTestId('practice-milestone-review');
  await expect(review).toContainText('Reported timing review (simulated)');
  await review.getByRole('button', { name: 'See a made-up timing example' }).click();
  const example = review.getByTestId('practice-milestone-example');
  await expect(example).toContainText('Made-up example, not this shipment:');
  await expect(example).toContainText('appears after');
  await expect(example).toContainText('Review the reported times.');
  await review.getByRole('button', { name: 'Hide made-up timing example' }).click();
  await expect(example).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
