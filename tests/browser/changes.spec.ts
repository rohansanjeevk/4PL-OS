// What changed this week (#201): the scan runs on the demo book, says what it compared, and each finding opens
// Explain and lists its shipments.
import { test, expect, loadDemo } from './fixtures';

test('what changed: findings with ranges, explain and shipments, or a plain empty state', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('analytics');
  await page.getByRole('button', { name: 'What changed', exact: true }).click();
  const view = page.locator('[aria-label="What changed"].scroll-y');
  await expect(page.getByTestId('changes-summary')).toContainText(/\d+ declines?/);
  await expect(page.getByTestId('changes-summary')).toContainText(/from \d+ shipments delivered in the last 7 days/);
  await expect(view).toContainText('Practice data');
  const n = await page.getByTestId('finding').count();
  if (n === 0) await expect(view).toContainText('Nothing changed beyond chance');
  else {
    const first = page.getByTestId('finding').first();
    await expect(first).toContainText(/Last 7 days .+ on \d+ shipments, against .+ on \d+ in the 28 days before/);
    await first.getByRole('button', { name: 'Shipments behind it' }).click();
    await expect(first.locator('button.mono').first()).toBeVisible();
    await first.getByRole('button', { name: /^Explain / }).click();
    await expect(page.getByRole('button', { name: 'Explain', exact: true })).toHaveClass(/bg-ink/);
  }
  expect(app.errors).toEqual([]);
});
