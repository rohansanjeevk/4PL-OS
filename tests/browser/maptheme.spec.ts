// The theme changes while a map is open (#1161): the live map, the Lanes map, the place finder and a trip map are
// repainted where they stand. Read from the pixels drawn, since a map's colours are not on the page. The device's
// setting and the app's own switch (data-theme on the page) are both followed.
import type { Locator, Page } from '@playwright/test';
import { test, expect, loadDemo, type App, WITH_3D } from './fixtures';

test.use(WITH_3D);

const shots = process.env.SHOTS;

/** The middle brightness of what the map shows, 0 to 255: sea and land cover most of it. */
async function brightness(page: Page, map: Locator): Promise<number> {
  const png = (await map.screenshot()).toString('base64');
  return page.evaluate(async (b64) => {
    const img = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/png' }));
    const g = new OffscreenCanvas(img.width, img.height).getContext('2d')!;
    g.drawImage(img, 0, 0);
    const { data } = g.getImageData(0, 0, img.width, img.height);
    const lum: number[] = [];
    for (let i = 0; i < data.length; i += 4 * 7) lum.push(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]);
    return lum.sort((a, b) => a - b)[lum.length >> 1];
  }, png);
}

async function follows({ page, errors }: App, map: Locator, name: string) {
  await map.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  const look = async (dark: boolean, step: string) => {
    const b = expect.poll(() => brightness(page, map), { timeout: 30_000, message: `${name}: ${step}` });
    await (dark ? b.toBeLessThan(70) : b.toBeGreaterThan(190));
    if (shots) await page.screenshot({ path: `${shots}/${name}-${step.replace(/ /g, '-')}.png` });
  };
  await look(false, 'light at first');
  await page.emulateMedia({ colorScheme: 'dark' });
  await look(true, 'device turns dark');
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  await look(false, 'switched to light');
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await look(true, 'switched to dark');
  expect(errors).toEqual([]);
}

test.beforeEach(({ page }) => page.emulateMedia({ colorScheme: 'light' }));

test('the live map and the Lanes map follow a theme change while open', async ({ app, page }) => {
  test.setTimeout(240_000);
  await loadDemo(app);
  await app.open('network');
  const live = page.getByTestId('live-map');
  await expect(live).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
  await follows(app, live, 'live');

  await page.emulateMedia({ colorScheme: 'light' });
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));
  await page.getByRole('button', { name: 'Lanes map', exact: true }).click();
  const lanes = page.getByTestId('lane-map');
  await expect(lanes).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
  await follows(app, lanes, 'lanes');
});

test('the place finder map follows a theme change while open', async ({ app, page }) => {
  await app.open('network');
  const main = page.locator('main');
  await main.getByRole('button', { name: /^Master data/ }).click();
  await main.getByRole('button', { name: /^Places \(/ }).click();
  const map = main.getByTestId('place-map');
  await expect(map.locator('canvas')).toBeVisible({ timeout: 30_000 });
  await follows(app, map, 'place');
});

test('a trip map follows a theme change while open', async ({ app, page }) => {
  test.setTimeout(180_000);
  await app.open('orders');
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Trips', exact: true }).click();
  const view = main.getByLabel('Trip planning');
  await view.getByRole('button', { name: 'Add a practice delivery day' }).click();
  await view.getByRole('button', { name: 'Plan trips for 9 orders' }).click({ timeout: 30_000 });
  const trip = view.getByTestId('trip').first();
  await trip.getByRole('button', { name: 'Show on a map' }).click({ timeout: 60_000 });
  await expect(trip.getByTestId('trip-route')).toContainText('Along the roads:', { timeout: 60_000 });
  await follows(app, trip.getByTestId('trip-map'), 'trip');
});
