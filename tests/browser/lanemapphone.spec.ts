// The lanes map on a phone (#1429): the map has a height of its own and stays usable with a lesson open, its credit is folded
// to a button that opens, and a row picked in the list under it brings the map back into view.
import { test, expect, loadDemo, WITH_3D } from './fixtures';

test.use(WITH_3D);

test('the lanes map can be used on a phone, with and without a lesson open', async ({ app, page }) => {
  test.setTimeout(180_000);
  await loadDemo(app);
  await page.setViewportSize({ width: 390, height: 844 });
  await app.open('network');
  await page.getByLabel('Tab', { exact: true }).first().selectOption({ label: 'Lanes map' });
  const map = page.getByTestId('lane-map');
  await expect(map).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
  const shot = async (n: string) => {
    if (!process.env.SHOTS) return;
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.waitForTimeout(800);
      await page.screenshot({ path: `${process.env.SHOTS}/390-${colorScheme}-${n}.png` });
    }
    await page.emulateMedia({ colorScheme: 'light' });
  };
  /** the part of the map on screen, in px */
  const seen = () =>
    map.evaluate((el) => {
      const r = el.getBoundingClientRect();
      let [top, bottom] = [r.top, Math.min(r.bottom, innerHeight)];
      for (let p = el.parentElement; p; p = p.parentElement) {
        const q = p.getBoundingClientRect();
        if (getComputedStyle(p).overflowY !== 'visible') [top, bottom] = [Math.max(top, q.top), Math.min(bottom, q.bottom)];
      }
      return Math.round(bottom - top);
    });
  expect((await map.boundingBox())!.height).toBeGreaterThanOrEqual(300);
  expect(await seen(), 'all of the map is on screen').toBeGreaterThanOrEqual(300);
  // the credit is open at first, then folds to a button that opens it again
  const credit = map.locator('.maplibregl-ctrl-attrib');
  await expect(credit).toContainText('OpenStreetMap', { useInnerText: true });
  await page.waitForTimeout(5_500);
  await shot('1-map');
  await expect(credit).not.toContainText('OpenStreetMap', { useInnerText: true });
  await credit.locator('.maplibregl-ctrl-attrib-button').click();
  await expect(credit).toContainText('OpenStreetMap', { useInnerText: true });
  await credit.locator('.maplibregl-ctrl-attrib-button').click();

  // a site picked in the list under the map comes up on the map, back in view
  const sites = page.getByRole('table', { name: 'Sites' });
  await sites.getByRole('button').last().scrollIntoViewIfNeeded();
  expect(await seen()).toBeLessThan(100);
  await sites.getByRole('button').last().click();
  await expect(page.getByTestId('site-closeup')).toBeVisible();
  await expect.poll(seen).toBeGreaterThanOrEqual(300);
  await shot('2-site');

  // with a lesson open the map keeps its height, and enough of it shows to press its buttons
  await page.evaluate(() => (location.hash = 'academy'));
  await page.getByRole('listitem', { name: 'Lesson: Read the maps: what is exact and what is not' }).getByRole('button', { name: /^Start/ }).click();
  await page.getByRole('region', { name: 'Lesson' }).getByRole('button', { name: /^Start the lesson$/ }).click();
  await page.evaluate(() => (location.hash = 'network'));
  await page.getByLabel('Tab', { exact: true }).first().selectOption({ label: 'Lanes map' });
  await expect(map).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
  expect((await map.boundingBox())!.height).toBeGreaterThanOrEqual(300);
  expect(await seen(), 'map on screen with a lesson open').toBeGreaterThanOrEqual(150);
  const zoom = Number(await map.getAttribute('data-zoom'));
  await map.getByRole('button', { name: 'Zoom in' }).click();
  await expect.poll(async () => Number(await map.getAttribute('data-zoom'))).toBeGreaterThan(zoom + 0.8);
  await shot('3-lesson');
  expect(app.errors).toEqual([]);
});

test.describe('by touch', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test('one finger on the map scrolls the screen, and does not move the map', async ({ app, page }) => {
    test.setTimeout(120_000);
    await app.open('network');
    await page.getByLabel('Tab', { exact: true }).first().selectOption({ label: 'Lanes map' });
    const map = page.getByTestId('lane-map');
    await expect(map).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
    const screen = page.getByLabel('Lanes map', { exact: true });
    await expect(map).not.toHaveAttribute('data-zoom', '0'); // 0 until the map has told the screen its zoom
    const zoom = await map.getAttribute('data-zoom');
    const top = (await map.boundingBox())!.y;
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y?: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y == null ? [] : [{ x: 200, y }] });
    await touch('touchStart', top + 250);
    for (let y = top + 240; y > top + 40; y -= 20) await touch('touchMove', y);
    await touch('touchEnd');
    await expect.poll(() => screen.evaluate((e) => e.scrollTop)).toBeGreaterThan(50);
    expect(await map.getAttribute('data-zoom')).toBe(zoom);
    expect(app.errors).toEqual([]);
  });
});
