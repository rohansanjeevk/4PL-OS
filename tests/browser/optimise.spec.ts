// Exact network design (#313): HiGHS loads in a background worker from the artifact folder and proves the cheapest
// layout, says how far the search's best was from it, and what relaxing each limit would save.
import { test, expect, loadDemo } from './fixtures';

test('network design: the cheapest layout proven with HiGHS', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await app.open('twin');
  await page.getByRole('tab', { name: 'Network design' }).click();
  const nd = page.getByTestId('netdesign');
  await page.getByLabel('Window').selectOption('182');
  await expect(nd.getByTestId('netdesign-verdict')).toContainText('layouts tried');
  await nd.getByRole('button', { name: 'Prove the cheapest layout' }).click();
  const ex = page.getByTestId('netdesign-exact');
  await expect(ex).toBeVisible({ timeout: 120_000 });
  await expect(ex).toContainText(/Proven: the search's best is the cheapest layout there is|The cheapest layout is .* above it|no layout keeps to these limits/);
  await expect(ex).toContainText(/Solved in \d+\.\d s/);
  const side = nd.getByRole('table', { name: 'Layouts side by side' });
  await expect(side).toContainText(/proven cheapest|Optimum \(HiGHS\)|Today/);
  await expect(page.getByRole('table', { name: 'What each limit costs' })).toContainText('Service limit 5 points lower');
  // shipments keep moving in the background, and the proof stays, dated, until a setting changes
  await page.waitForTimeout(12_000);
  await expect(ex).toContainText(/Shipments as of \d\d:\d\d/, { timeout: 100 });
  // a new limit clears the proof
  await page.getByLabel('Service limit').selectOption('0.9');
  await expect(ex).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
