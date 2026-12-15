// The guided demo loads its data, and the process map built on it draws, traces a path and hands the
// shipments behind it to Shipments. Assertions taken from the smoke22.py walk-through.
import { test, expect } from './fixtures';

test('guided demo data feeds the process map', async ({ app }) => {
  const { page } = app;
  await app.open();
  await page.getByRole('button', { name: 'Guided demo' }).click();
  await page.getByRole('button', { name: 'Load the demo data' }).click();
  await expect
    .poll(async () => {
      const m = /(\d+) shipments tracked, (\d+) delivered/.exec(await page.locator('body').innerText());
      return m ? Number(m[1]) >= 60 && Number(m[2]) >= 20 : false;
    }, { timeout: 90_000, message: 'demo data loaded' })
    .toBe(true);
  await page.getByRole('button', { name: 'Exit the guided demo' }).click();

  await page.evaluate(() => (location.hash = 'analytics'));
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Process map' }).click();
  const svg = main.locator('svg[role="img"]');
  await expect(svg.locator('[data-node]').first()).toBeVisible();
  expect(await svg.locator('[data-node]').count()).toBeGreaterThan(3);
  expect(await svg.locator('[data-edge]').count()).toBeGreaterThan(2);

  // steps never overlap
  const boxes = await svg.locator('[data-node] rect').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }));
  const clashes = boxes.filter((a, i) => boxes.slice(i + 1).some((c) => a[0] < c[0] + c[2] && c[0] < a[0] + a[2] && a[1] < c[1] + c[3] && c[1] < a[1] + a[3]));
  expect(clashes, 'overlapping steps').toEqual([]);

  // selecting a path lists the shipments that took it
  const paths = main.locator('section').filter({ hasText: 'The paths taken' }).locator('tbody tr');
  expect(await paths.count()).toBeGreaterThan(1);
  const row = paths.nth(1);
  const want = Number((await row.locator('td').nth(2).innerText()).replace(/\D/g, ''));
  await row.click();
  const drill = main.locator('section').filter({ hasText: 'latest against plan first' });
  await expect(drill.locator('tbody tr').first()).toBeVisible();
  expect(want).toBeGreaterThan(0);
  expect(await drill.locator('tbody tr').count()).toBe(want);
  expect(await svg.locator('[data-edge][opacity="0.12"]').count(), 'other connections dimmed').toBeGreaterThan(0);

  // and hands them over to Shipments
  await drill.getByRole('button', { name: 'in Shipments' }).click();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#shipments');
  await expect(main).toContainText('Process map:');
  expect(await main.locator('tbody tr').count()).toBe(want);

  expect(app.errors).toEqual([]);
});
