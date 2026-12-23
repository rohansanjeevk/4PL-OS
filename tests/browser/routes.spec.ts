// Every app opens without an error, first on an empty book and then with simulated shipments in it.
import { test, expect, WITH_3D } from './fixtures';

test.use(WITH_3D);

const ROUTES = ['tower', 'mywork', 'globe', 'radar', 'twin', 'ops', 'shipments', 'exceptions', 'intake', 'network', 'data', 'orders', 'audit', 'analytics', 'evolution', 'processes'];

test('every app opens on an empty book', async ({ app }) => {
  await app.open();
  await expect(app.page.getByRole('button', { name: 'Generate 100 simulated shipments' })).toBeVisible();
  for (const r of ROUTES) {
    await app.open(r);
    await expect(app.page.locator('main'), `#${r} shows something`).not.toBeEmpty();
  }
  expect(app.errors).toEqual([]);
});

test('every app opens with 100 simulated shipments', async ({ app }) => {
  const { page } = app;
  await app.open();
  await page.getByRole('button', { name: 'Generate 100 simulated shipments' }).click();
  await expect(page.getByRole('button', { name: 'Generate 100 simulated shipments' })).toBeHidden({ timeout: 60_000 });
  await expect(page.getByText(/Creating shipments/)).toBeHidden({ timeout: 60_000 });
  for (const r of ROUTES) {
    await page.evaluate((h) => (location.hash = h), r);
    await expect(page.locator('main'), `#${r} shows something`).not.toBeEmpty();
    await page.waitForTimeout(300);
  }
  await page.evaluate(() => (location.hash = 'shipments'));
  await expect(page.locator('main tbody tr').first()).toBeVisible();
  expect(await page.locator('main tbody tr').count()).toBeGreaterThan(10);
  expect(app.errors).toEqual([]);
});
