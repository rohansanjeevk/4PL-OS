// Worst-case search (#248): the search finds disruptions and runs them in full beside the library.
import { test, expect, loadDemo } from './fixtures';

test('stress test: find the worst case', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await app.open('twin');
  await page.getByRole('tab', { name: 'Stress test' }).click();
  await page.getByRole('button', { name: 'Find the worst case' }).click();
  const s = page.getByTestId('worst-summary');
  await expect(s).toContainText(/Checked \d+ combinations of \d+ candidate disruptions/, { timeout: 120_000 });
  await expect(s).toContainText(/Worst found: \+[\d.]+ late deliveries \(\d+ to \d+\), against \+[\d.]+ for the worst scenario in the library/, { timeout: 120_000 });
  await expect(page.getByText('Found by the worst-case search: ').first()).toBeVisible();
  expect(app.errors).toEqual([]);
});
