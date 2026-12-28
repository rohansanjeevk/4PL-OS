// 3D views follow a change of look, and of light and dark, while they are open (#1585): what is drawn after the switch is what a
// view opened in the new look draws, and going back gives the first picture again, so the angle and the day were kept.
import type { Locator, Page } from '@playwright/test';
import { test, expect, loadDemo, WITH_3D } from './fixtures';

test.use(WITH_3D);

const shots = process.env.SHOTS;
/** How far apart two pictures of the same place are, 0 to 255, over the pixels that differ from the ground in either. */
async function apart(page: Page, a: Buffer, b: Buffer): Promise<number> {
  return page.evaluate(
    async (all) => {
      const px = await Promise.all(
        all.map(async (b64) => {
          const img = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/png' }));
          const g = new OffscreenCanvas(img.width, img.height).getContext('2d')!;
          g.drawImage(img, 0, 0);
          return g.getImageData(0, 0, img.width, img.height).data;
        }),
      );
      if (px[0].length !== px[1].length) return 255;
      const ground = [px[0].slice(4 * 50, 4 * 50 + 3), px[1].slice(4 * 50, 4 * 50 + 3)];
      let sum = 0;
      let n = 0;
      for (let i = 0; i < px[0].length; i += 4) {
        const drawn = px.some((p, k) => [0, 1, 2].some((c) => Math.abs(p[i + c] - ground[k][c]) > 24));
        if (!drawn) continue;
        n++;
        sum += Math.max(...[0, 1, 2].map((c) => Math.abs(px[0][i + c] - px[1][i + c])));
      }
      return n ? sum / n : 0;
    },
    [a.toString('base64'), b.toString('base64')],
  );
}
async function look(page: Page, name: string, id: string | null) {
  await page.locator('header').getByRole('button', { name: 'Look', exact: true }).click();
  await page.getByRole('menu', { name: 'Look' }).getByRole('menuitemradio', { name, exact: true }).click();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.look ?? null)).toBe(id);
  await page.keyboard.press('Escape');
}
/** `reopen` closes the 3D view and opens it again, which has always taken the colours of the moment. */
async function follows(page: Page, name: string, view: Locator, reopen: () => Promise<void>) {
  const canvas = view.locator('canvas');
  await expect(canvas).toBeVisible({ timeout: 60_000 });
  const see = async (step: string) => {
    await canvas.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await page.mouse.move(2, 2);
    await page.waitForTimeout(900);
    if (shots) await page.screenshot({ path: `${shots}/${name}-${step}.png` });
    return canvas.screenshot();
  };
  await reopen();
  const first = await see('1-before');
  await look(page, 'Engraved Ledger', 'engraved');
  await page.emulateMedia({ colorScheme: 'dark' });
  const after = await see('2-after');
  await reopen();
  const fresh = await see('3-opened-again');
  expect(await apart(page, after, fresh), `${name}: as a view opened in the new look`).toBeLessThan(3);
  expect(await apart(page, first, after), `${name}: the switch is seen at all`).toBeGreaterThan(20);

  // turned by hand, then there and back: the same picture, so the angle is kept
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 90, box.y + box.height / 2 + 20, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(1500); // the loading view glides to a stop
  const turned = await see('4-turned');
  expect(await apart(page, fresh, turned), `${name}: it turned`).toBeGreaterThan(5);
  await look(page, 'Current', null);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForTimeout(400);
  await look(page, 'Engraved Ledger', 'engraved');
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await apart(page, turned, await see('5-there-and-back')), `${name}: the angle is kept`).toBeLessThan(3);
  await look(page, 'Current', null);
  await page.emulateMedia({ colorScheme: 'light' });
}
const flatAndBack = (view: Locator) => async () => {
  await view.getByRole('button', { name: 'Flat', exact: true }).click();
  await view.getByRole('button', { name: '3D', exact: true }).click();
  await expect(view).toHaveAttribute('data-mode', /^3d-web/, { timeout: 60_000 });
};

// still frames, so two pictures can be compared
test.beforeEach(({ page }) => page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' }));

test('the risk cascade and the futures fan follow the look', async ({ app, page }) => {
  test.setTimeout(300_000);
  await loadDemo(app);
  await app.open('network');
  await page.getByRole('button', { name: /^Risk & resilience/ }).click();
  await page.locator('#cascade-day').fill('12');
  const cascade = page.getByTestId('risk-cascade');
  await follows(page, 'cascade', cascade, flatAndBack(cascade));
  await expect(page.locator('#cascade-day')).toHaveValue('12');

  await page.evaluate(() => (location.hash = 'twin'));
  const fan = page.getByTestId('futures-fan');
  await expect(fan).toHaveAttribute('data-mode', /^3d-web/, { timeout: 90_000 });
  await follows(page, 'fan', fan, flatAndBack(fan));
  expect(app.errors).toEqual([]);
});

test('capacity against demand follows the look', async ({ app, page }) => {
  test.setTimeout(300_000);
  await loadDemo(app);
  await app.open('analytics');
  await page.getByRole('button', { name: 'Demand planning', exact: true }).click();
  await page.getByLabel('Demand planning', { exact: true }).getByRole('button', { name: 'Add practice sales history' }).click();
  await expect(page.getByTestId('demand-msg')).toContainText('practice sales rows (simulated)', { timeout: 90_000 });
  await page.getByRole('button', { name: 'Supply planning', exact: true }).click();
  await page.getByLabel('Supply planning', { exact: true }).getByRole('button', { name: 'Add practice supply sources' }).click();
  const surface = page.getByTestId('supply-surface');
  await expect(surface).toHaveAttribute('data-mode', /^3d-web/, { timeout: 60_000 });
  await follows(page, 'surface', surface, flatAndBack(surface));
  expect(app.errors).toEqual([]);
});

test('the 3D loading plan follows the look', async ({ app, page }) => {
  test.setTimeout(300_000);
  await app.open('orders');
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Generate 12 sample orders' }).click();
  await expect(main.locator('tbody tr').first()).toBeVisible();
  const tab = main.getByRole('button', { name: 'Loading', exact: true });
  await tab.click();
  const picks = main.getByRole('complementary', { name: 'Loads to pack' }).getByRole('button').filter({ hasText: /20GP|40GP|40HC|Tata|SXL|MXL|trailer/ });
  await expect(picks.first()).toBeVisible();
  const view = main.getByTestId('load-3d-view');
  let at = 0;
  for (const n = await picks.count(); at < n; at++) {
    await picks.nth(at).click();
    await expect(main.getByRole('region', { name: '3D loading plan' })).toBeVisible();
    if (await view.count()) break;
  }
  await follows(page, 'loading', view, async () => {
    await main.getByRole('button', { name: 'Trips', exact: true }).click();
    await expect(view).toHaveCount(0);
    await tab.click();
    await picks.nth(at).click();
    await expect(view.locator('canvas')).toBeVisible();
  });
  expect(app.errors).toEqual([]);
});
