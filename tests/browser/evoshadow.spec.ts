// Shadow running (#843): a version that passed the held-out test predicts the practice shipments under way without being
// used, the record survives a reload, and once live its check stays open. Claude is a stand-in with one fixed candidate.
import { test, expect, loadDemo } from './fixtures';

const NOW = new Date('2026-12-22T09:00:00Z');

test('a waiting version runs in shadow, unused, and its live check stays open', async ({ app }) => {
  test.setTimeout(180_000);
  const { page } = app;
  await page.clock.install({ time: NOW }); // the simulated year depends on the date, and so does whether the stand-in passes
  await page.addInitScript(() => {
    const code = 'function predictDelayH(f) {\n  return f.carriedDelayH + 0.3 * f.route.reduce((a, r) => a + (r.net7dH || 0), 0);\n}';
    (window as any).claude = {
      use: async (cap: string) => {
        if (cap !== 'sample') throw new Error('not available in this test');
        return { json: async () => ({ candidates: [{ title: 'Delay others met', rationale: 'Adds what others met on the steps ahead.', code }] }), limits: async () => ({}) };
      },
    };
  });
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'evolution'));
  await page.getByRole('button', { name: 'Test data', exact: true }).click();
  await page.getByLabel('World size').selectOption({ label: '1 year · ~9,000 shipments' });
  await page.getByRole('button', { name: /Generate (the|a new) world/ }).click();
  await expect(page.getByText('Built in')).toBeVisible({ timeout: 90_000 });
  await page.getByRole('button', { name: 'Versions', exact: true }).click();
  await page.getByRole('button', { name: 'Rewrite the ETA predictor' }).click();
  await expect(page.getByText(/Rewriting the ETA predictor: done/)).toBeVisible({ timeout: 60_000 });
  const row = page.getByRole('row', { name: /Delay others met/ });
  await row.click();

  const shadow = page.getByTestId('shadow');
  await expect(shadow).toContainText(/Predicted [\d,]+ arrivals without being used\. \d+ of the 30 needed are due\./, { timeout: 30_000 });
  await expect(shadow).toContainText('Practice shipments.');
  await expect(row).not.toContainText('Live'); // running in shadow does not put it live

  for (const [width, height] of [[1024, 768], [390, 844]] as const) {
    await page.setViewportSize({ width, height });
    await shadow.scrollIntoViewIfNeeded();
    const box = (await shadow.boundingBox())!;
    expect(box.x + box.width, `${width} px`).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
  await page.setViewportSize({ width: 1280, height: 900 });

  // what was predicted is kept
  await page.reload();
  await page.getByRole('button', { name: 'Versions', exact: true }).click();
  await page.getByRole('row', { name: /Delay others met/ }).click();
  await expect(shadow).toContainText(/Predicted [\d,]+ arrivals/, { timeout: 30_000 });

  await page.getByRole('button', { name: 'Approve and ship live' }).click();
  await expect(page.getByText(/Watching: \d+ of 6 deliveries/)).toBeVisible({ timeout: 30_000 });
  await expect(shadow).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
