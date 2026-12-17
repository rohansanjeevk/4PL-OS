// Data quality (#203): scores by carrier, source and client on the demo book, with each check's share and range.
import { test, expect, loadDemo } from './fixtures';

test('data quality: scores by carrier, source and client, with each check opened', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('analytics');
  await page.getByRole('button', { name: 'Data quality', exact: true }).click();
  const view = page.locator('[aria-label="Data quality"].scroll-y');
  await expect(page.getByTestId('dq-summary')).toContainText(/\d+ of \d+ carriers under 80/);
  await expect(view).toContainText('Practice data: the messages are simulated.');
  const table = page.getByRole('table', { name: 'Scores' });
  await expect(table).toContainText('Steps never reported');
  await table.getByRole('row').nth(1).getByRole('button').click();
  await expect(table).toContainText(/\d+(\.\d)?% \(\d+(\.\d)?% to \d+(\.\d)?%\), \d+ of \d+/);
  await page.getByRole('tab', { name: 'By source' }).click();
  await expect(table).toContainText('Simulator');
  await page.getByRole('tab', { name: 'By client' }).click();
  await expect(table.getByRole('row')).not.toHaveCount(1);
  expect(app.errors).toEqual([]);
});
