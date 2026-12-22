// Evolution with no Claude (#842): a rewrite falls back to the built-in search instead of failing, and the search can
// be asked for directly. What it finds goes through the same checks, so either outcome is a pass here.
import { test, expect } from './fixtures';

test('with no Claude, a rewrite uses the built-in search and ends cleanly', async ({ app }) => {
  test.setTimeout(180_000);
  const { page } = app;
  await app.open('evolution');
  await page.getByRole('button', { name: 'Test data', exact: true }).click();
  await page.getByLabel('World size').selectOption({ label: '90 days · ~2,300 shipments' });
  await page.getByRole('button', { name: /Generate (the|a new) world/ }).click();
  await expect(page.getByText('Built in', { exact: true })).toBeVisible({ timeout: 120_000 });
  await page.getByRole('button', { name: 'Versions', exact: true }).click();
  await page.getByRole('button', { name: 'Rewrite the ETA predictor' }).click();
  await expect(page.getByText(/Using the built-in search instead/)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/Rewriting the ETA predictor: done/)).toBeVisible({ timeout: 60_000 });
  const outcome = page.getByText(/Sending the one finalist to the test|nothing was sent to the test/);
  await expect(outcome).toBeVisible();
  await page.getByRole('button', { name: 'Tune the early-warning rule' }).click();
  await expect(page.getByText(/Rewriting the early-warning rule: done/)).toBeVisible({ timeout: 60_000 });
  await expect(outcome).toBeVisible();
  expect(app.errors).toEqual([]);
});
