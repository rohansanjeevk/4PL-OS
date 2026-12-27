// What MapLibre draws on a map (#1439), on each of the four that draw roads: the credit names OpenStreetMap, with a link to its
// licence, and Natural Earth, zoomed out and zoomed in; and the buttons and the credit are dark on a dark page.
import type { Locator, Page } from '@playwright/test';
import { test, expect, loadDemo, WITH_3D } from './fixtures';

test.use(WITH_3D);

/** The mean brightness, 0 to 255, of the colour behind an element. */
const behind = (l: Locator) => l.evaluate((e) => { const c = getComputedStyle(e).backgroundColor.match(/[\d.]+/g)!.map(Number); return (c[0] + c[1] + c[2]) / 3; });

async function check(page: Page, map: Locator, name: string) {
  await map.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  const credit = map.locator('.maplibregl-ctrl-attrib');
  const said = async (when: string) => {
    // MapLibre hides the box when nothing drawn has a credit, and leaves the old text in it
    await expect(credit, `${name}, ${when}`).toBeVisible();
    if (!(await credit.evaluate((e) => e.classList.contains('maplibregl-compact-show')))) await credit.locator('.maplibregl-ctrl-attrib-button').click();
    await expect(credit, `${name}, ${when}`).toContainText('OpenStreetMap contributors (ODbL)', { useInnerText: true });
    await expect(credit, `${name}, ${when}`).toContainText('Natural Earth', { useInnerText: true });
    await expect(credit.getByRole('link', { name: 'OpenStreetMap' })).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright');
  };
  const buttons = map.locator('.maplibregl-ctrl-group');
  const out = map.getByRole('button', { name: 'Zoom out' });
  const into = map.getByRole('button', { name: 'Zoom in' });
  // pressed from the page: the button switches itself off at the end of its range, between a look at it and a click
  const press = (b: Locator) => b.evaluate((e: HTMLButtonElement) => e.click());
  for (let i = 0; i < 8; i++) await press(out);
  await page.waitForTimeout(1_000);
  await said('zoomed out');
  await expect(async () => {
    await press(into);
    await expect(into, `${name} is zoomed right in`).toBeDisabled({ timeout: 400 });
  }).toPass({ timeout: 60_000, intervals: [50] }); // a zoom step takes 0.3 s; the usual pause here is a second (#879)
  await said('zoomed in');
  for (const [theme, dark] of [['light', false], ['dark', true]] as const) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    for (const [what, l] of [['buttons', buttons], ['credit', credit]] as const) {
      const b = expect.poll(() => behind(l), { message: `${name}: ${what}, ${theme}` });
      await (dark ? b.toBeLessThan(70) : b.toBeGreaterThan(220));
    }
    await page.waitForTimeout(700);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${theme}-${page.viewportSize()!.width}.png` });
  }
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));
}

for (const width of [1440, 390]) {
  test(`the live map, lanes map and place map credit their roads and follow the theme, at ${width} px`, async ({ app, page }) => {
    test.setTimeout(240_000);
    await loadDemo(app);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await app.open('network');
    const main = page.locator('main');
    const tab = async (name: string) => {
      if (width === 390) await page.getByLabel('Tab', { exact: true }).first().selectOption({ label: name });
      else await main.getByRole('button', { name, exact: true }).click();
    };
    const live = page.getByTestId('live-map');
    await expect(live).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
    await check(page, live, 'live');
    await tab('Lanes map');
    const lanes = page.getByTestId('lane-map');
    await expect(lanes).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
    await check(page, lanes, 'lanes');
    await tab('Master data');
    await main.getByRole('button', { name: /^Places \(/ }).click();
    const place = main.getByTestId('place-map');
    await expect(place.locator('canvas')).toBeVisible({ timeout: 30_000 });
    await check(page, place, 'place');
    expect(app.errors).toEqual([]);
  });
}

test('a trip map credits its roads and follows the theme', async ({ app, page }) => {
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
  await check(page, trip.getByTestId('trip-map'), 'trip');
  expect(app.errors).toEqual([]);
});
