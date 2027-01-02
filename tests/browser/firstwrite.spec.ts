// The first write after opening (#2123, #2263): what every write is checked against comes with the page, so an approval needs no file
// at that moment. With the connection gone, or this tab left open over a new version, it is still checked and still saved.
import { test, expect } from './fixtures';

test('an approval saves when no more of the app can be loaded', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await app.open();
  await page.getByRole('button', { name: /Watch agents/ }).first().click();
  await expect(page.getByText('Awaiting your decision').first()).toBeVisible({ timeout: 90_000 });
  const main = page.locator('main');
  await expect(main.getByRole('button', { name: /^Approve( \d+ moves?| the plan| with no paid moves)/ })).toBeVisible({ timeout: 60_000 });

  // a fresh tab with the plan open, and then nothing more can be loaded
  await page.reload();
  await page.evaluate(() => (location.hash = 'ops'));
  await main.getByRole('button', { name: /^Open OPS-/ }).first().click({ timeout: 60_000 });
  const approve = main.getByRole('button', { name: /^Approve( \d+ moves?| the plan| with no paid moves)/ });
  await expect(approve).toBeVisible({ timeout: 60_000 });
  const asked: string[] = [];
  await page.route(/\.js(\?|$)/, (r) => (asked.push(r.request().url().split('/').pop()!), r.abort()));
  await approve.click();

  await expect(approve).toBeHidden({ timeout: 30_000 });
  await expect(main.getByRole('alert')).toHaveCount(0);
  const saved = () => page.evaluate(() => (localStorage.getItem('fourpl-os-local-v1') ?? '').includes('OPS_PLAN_DECIDED'));
  await expect.poll(saved, { timeout: 15_000, message: 'the decision is in the log' }).toBe(true);
  expect(asked.filter((f) => /^(liveprice|credit)\./.test(f))).toEqual([]);
});
