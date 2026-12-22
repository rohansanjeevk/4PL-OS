// The Evolution screen opens with its answer (#839): better or not, by how much, and what waits for a person; then, once
// a version is approved, what it promised. Claude is a stand-in with one fixed candidate that passes every test.
import { test, expect } from './fixtures';

const NOW = new Date('2026-12-22T09:00:00Z');

test('the screen says where things stand before and after a version goes live', async ({ app }) => {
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
  const tab = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await app.open('evolution');
  const over = page.getByTestId('evo-overview');
  await expect(over.getByRole('heading', { level: 2 })).toContainText('Too few deliveries to say');
  await over.getByRole('button', { name: 'Get test data' }).click();
  await page.getByLabel('World size').selectOption({ label: '1 year · ~9,000 shipments' });
  await page.getByRole('button', { name: /Generate (the|a new) world/ }).click();
  await expect(page.getByText('Built in')).toBeVisible({ timeout: 90_000 });

  await tab('Overview');
  await expect(over.getByRole('heading', { level: 2 })).toContainText(/off by \d+\.\d h on average, with the version it came with/, { timeout: 60_000 });
  await expect(over).toContainText('Not your freight: Simulated world');
  await expect(over).toContainText('Nothing waits for a decision.');

  await over.getByRole('button', { name: 'Improve it' }).click();
  await page.getByRole('button', { name: 'Rewrite the ETA predictor' }).click();
  await expect(page.getByText(/Rewriting the ETA predictor: done/)).toBeVisible({ timeout: 60_000 });
  await tab('Overview');
  await expect(over).toContainText('1 version waits for a decision.');
  await over.getByRole('button', { name: 'Review it' }).click();
  await expect(page.getByRole('heading', { name: 'Delay others met' })).toBeInViewport(); // the version, not the controls above it
  await page.getByRole('button', { name: 'Approve and ship live' }).click();
  await expect(page.getByText(/Watching: \d+ of 6 deliveries/)).toBeVisible({ timeout: 30_000 });

  await tab('Overview');
  await expect(over.getByRole('heading', { level: 2 })).toContainText(/\d+\.\d h closer than the version it came with/, { timeout: 60_000 });
  await expect(over).toContainText(/\d+\.\d h with the first version on the same [\d,]+ deliveries/);
  await expect(over).toContainText('Nothing waits for a decision.');
  await expect(page.getByTestId('descent')).toContainText(/Delay others met.*Live now.*Promised \+\d+\.\d% in tests on simulated freight\. Not checked on deliveries since then yet\./s);

  for (const [width, height] of [[1024, 768], [390, 844]] as const) {
    await page.setViewportSize({ width, height });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width} px`).toBeLessThanOrEqual(0);
  }
  expect(app.errors).toEqual([]);
});
