// What a proposed Evolution version would change (#840): run on the practice shipments in flight and on the held-out
// deliveries by group, before anyone approves it. Claude is replaced by a stand-in with one fixed candidate.
import { test, expect, loadDemo } from './fixtures';

test('an approver sees what a proposed version would change, and it fits a phone', async ({ app }) => {
  test.setTimeout(180_000);
  const { page } = app;
  await page.addInitScript(() => {
    const code = 'function predictDelayH(f) {\n  return f.carriedDelayH + (f.mode === "ocean" ? 200 : 0);\n}';
    (window as any).claude = {
      use: async (cap: string) => {
        if (cap !== 'sample') throw new Error('not available in this test');
        return { json: async () => ({ candidates: [{ title: 'Ocean runs late', rationale: 'Adds 200 h to every ocean shipment.', code }] }), limits: async () => ({}) };
      },
    };
  });
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'evolution'));
  await page.getByRole('button', { name: 'Test data', exact: true }).click();
  await page.getByLabel('World size').selectOption({ label: '90 days · ~2,300 shipments' });
  await page.getByRole('button', { name: /Generate (the|a new) world/ }).click();
  await expect(page.getByText('Built in')).toBeVisible({ timeout: 90_000 });
  await page.getByRole('button', { name: 'Versions', exact: true }).click();
  await page.getByRole('button', { name: 'Rewrite the ETA predictor' }).click();
  await expect(page.getByText(/Rewriting the ETA predictor: done/)).toBeVisible({ timeout: 60_000 });
  await page.getByRole('row', { name: /Ocean runs late/ }).click();

  const panel = page.getByTestId('impact');
  await panel.getByRole('button', { name: 'Show what would change' }).click();
  await expect(panel).toContainText(/Of \d+ shipments in flight, \d+ arrivals would move by 6 h or more/, { timeout: 30_000 });
  await expect(panel).toContainText('Practice shipments.');
  await expect(panel).toContainText(/Worse for .*Ocean/);
  await expect(panel).toContainText('from: Simulated world');
  await expect(panel.getByRole('table', { name: 'Who gains and who loses' }).getByRole('row', { name: /^Ocean/ })).toContainText('Worse');

  for (const [width, height] of [[1024, 768], [390, 844]] as const) {
    await page.setViewportSize({ width, height });
    await panel.scrollIntoViewIfNeeded();
    const box = (await panel.boundingBox())!;
    expect(box.x, `${width} px`).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, `${width} px`).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
  // a shipment in the list opens
  await panel.getByRole('table', { name: 'Biggest moves' }).getByRole('button').first().click();
  await expect(page).toHaveURL(/#shipments/);
  expect(app.errors).toEqual([]);
});
