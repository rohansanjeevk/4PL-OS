// The first write after opening (#2123): the checks inside put() load on demand. If one of those files
// cannot load (the connection has gone, or the tab was left open over a new version), the approval must
// fail with a plain message and write nothing — never pass a check that did not load.
import { test, expect } from './fixtures';

test('an approval whose check cannot load fails plainly and orders nothing', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await app.open();
  await page.getByRole('button', { name: /Watch agents/ }).first().click();
  await expect(page.getByText('Awaiting your decision').first()).toBeVisible({ timeout: 90_000 });
  const main = page.locator('main');
  await expect(main.getByRole('button', { name: /^Approve \d+ moves?/ })).toBeVisible({ timeout: 60_000 });

  // a fresh tab over a new version: the guard files are gone
  await page.route(/\/(liveprice|credit)\.[^/]*\.js/, (r) => r.abort());
  await page.reload();
  await page.evaluate(() => (location.hash = 'ops'));
  await main.getByRole('button', { name: /^Open OPS-/ }).first().click({ timeout: 60_000 });
  const approve = main.getByRole('button', { name: /^Approve \d+ moves?/ });
  await expect(approve).toBeVisible({ timeout: 60_000 });
  const before = await page.evaluate(() => localStorage.getItem('fourpl-os-local-v1')?.length ?? 0);
  await approve.click();

  await expect(main.getByRole('alert')).toContainText('part of the app did not load, so nothing was written');
  await expect(main.getByText('Awaiting your decision').first()).toBeVisible();
  await expect(approve).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('fourpl-os-local-v1')?.length ?? 0)).toBe(before);
  // the files can be had again: the same button works, with no reload (#2205, scripts/retry-loads.mjs)
  await page.unroute(/\/(liveprice|credit)\.[^/]*\.js/);
  await approve.click();
  await expect(approve).toHaveCount(0, { timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => localStorage.getItem('fourpl-os-local-v1')?.length ?? 0)).toBeGreaterThan(before);
  expect(app.errors.filter((e) => e.startsWith('page:'))).toEqual([]);
});
