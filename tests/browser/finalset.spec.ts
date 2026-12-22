// Evolution's untouched final set (#88): a rewrite on a simulated world reserves the newest deliveries before
// anything is scored, and the module shows its final-set panel apart from its held-out results.
// Claude is replaced by a stand-in that returns one fixed candidate, so no network is used.
import { test, expect } from './fixtures';

test('a rewrite reserves an untouched final set and shows it apart from held-out results', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await page.addInitScript(() => {
    const code = 'function predictDelayH(f) {\n  return (f.carriedDelayH || 0) * 0.98 + 0.1;\n}';
    (window as any).claude = {
      use: async (cap: string) => {
        if (cap !== 'sample') throw new Error('not available in this test');
        return { json: async () => ({ candidates: [{ title: 'Damped carried delay', rationale: 'Shrink the carried delay slightly.', code }] }), limits: async () => ({}) };
      },
    };
  });
  await app.open('evolution');
  await page.getByRole('button', { name: 'Test data', exact: true }).click();
  await page.getByRole('button', { name: 'Simulated world' }).click();
  await page.getByLabel('World size').selectOption({ label: '90 days · ~2,300 shipments' });
  await page.getByRole('button', { name: /Generate (the|a new) world/ }).click();
  await expect(page.getByText('Built in')).toBeVisible({ timeout: 120_000 });
  await page.getByRole('button', { name: 'Versions', exact: true }).click();
  await page.getByRole('button', { name: 'Rewrite the ETA predictor' }).click();
  await expect(page.getByText(/kept untouched for the final check/)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/Rewriting the ETA predictor: done/)).toBeVisible({ timeout: 60_000 });
  await page.getByRole('row', { name: /Damped carried delay/ }).click();
  const panel = page.getByTestId('final-panel');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText(/Set: \d+ deliveries from \d{4}-\d\d-\d\d to \d{4}-\d\d-\d\d/);
  await expect(panel).toContainText('The strategy rewriter is never told these results.');
  await expect(page.getByText(/Held-out test \(\d+ shipments\)/)).toBeVisible();
  expect(app.errors).toEqual([]);
});
