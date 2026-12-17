// Arrival ranges with a stated coverage (#245): the record in Prediction quality, and the range on a shipment.
import { test, expect, loadDemo } from './fixtures';

test('arrival ranges: coverage record and a range on a shipment in transit', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('analytics');
  await page.getByRole('button', { name: 'Prediction quality', exact: true }).click();
  const cov = page.getByTestId('coverage');
  await expect(cov).toContainText(/Arrivals inside their range\d+%/);
  await expect(cov).toContainText('aimed at 80%');
  await expect(cov).toContainText('A fixed range built once');
  await app.open('shipments');
  const row = page.getByRole('row').filter({ hasText: /In transit|At port|In customs/ }).first();
  await row.click();
  await expect(page.getByTestId('arrival-range')).toContainText(/80% range: .+ to .+/);
  expect(app.errors).toEqual([]);
});
