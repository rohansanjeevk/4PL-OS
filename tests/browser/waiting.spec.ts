// Waiting for data (#469): while a screen's file is on its way, the app shows the shared animation with words,
// announced as a status; with reduced motion the parcel stands still and the words stay.
import { test, expect } from './fixtures';

async function holdAnalytics(page: import('@playwright/test').Page, ms: number) {
  await page.route(/\/Analytics\.[0-9a-f]+\.js$/, async (route) => {
    await new Promise((r) => setTimeout(r, ms));
    await route.fallback();
  });
}

test('a screen on its way shows the moving parcel and the words', async ({ app }) => {
  const { page } = app;
  await app.open();
  await holdAnalytics(page, 2500);
  await page.evaluate(() => (location.hash = '#analytics'));
  const wait = page.getByRole('status').filter({ hasText: 'Loading…' });
  await expect(wait).toBeVisible();
  const parcel = wait.locator('.wait-parcel');
  expect(await parcel.evaluate((el) => getComputedStyle(el).animationName)).toBe('wait-move');
  await expect(page.getByRole('button', { name: 'What changed', exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('waiting')).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

test('with reduced motion the parcel stands still and the words stay', async ({ app }) => {
  const { page } = app;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await app.open();
  await holdAnalytics(page, 2500);
  await page.evaluate(() => (location.hash = '#analytics'));
  const wait = page.getByRole('status').filter({ hasText: 'Loading…' });
  await expect(wait).toBeVisible();
  expect(await wait.locator('.wait-parcel').evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
  await expect(page.getByRole('button', { name: 'What changed', exact: true })).toBeVisible({ timeout: 30_000 });
});
