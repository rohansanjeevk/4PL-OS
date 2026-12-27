// The Academy lesson on reading the maps (#732), done as it is written on a computer and on a phone: every tab and button
// its hints name is pressed, and each thing it says is simplified or estimated is read on the screen it sends you to.
import { test, expect, WITH_3D, type App } from './fixtures';

test.use(WITH_3D);
const TITLE = 'Read the maps: what is exact and what is not';

async function walk(app: App, name: string) {
  const { page } = app;
  const main = page.locator('main');
  const bar = page.getByRole('region', { name: 'Lesson' });
  const step = bar.getByTestId('lesson-step');
  const phone = page.viewportSize()!.width < 640;
  const shot = async (n: string) => {
    if (!process.env.SHOTS) return;
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(700); // the map repaints in the new colours
      await page.screenshot({ path: `${process.env.SHOTS}/${name}-${scheme}-${n}.png` });
    }
    await page.emulateMedia({ colorScheme: 'light' });
  };
  const hinted = async (...names: string[]) => {
    // a new step folds the hint a moment after its text shows, so one opened too early closes again (#879)
    const shown = bar.getByTestId('lesson-hint');
    await expect(async () => {
      if (!(await shown.isVisible())) await bar.getByRole('button', { name: 'Hint', exact: true }).click({ timeout: 1_000 });
      for (const n of names) await expect(shown).toContainText(n, { timeout: 1_000 });
    }).toPass({ timeout: 20_000 });
  };
  const showMe = () => bar.getByRole('button', { name: 'Show me' }).click();
  const answer = async (choice: string) => {
    const choices = bar.getByRole('group', { name: 'Choose an answer' }).getByRole('button');
    for (const b of await choices.all()) { const r = (await b.boundingBox())!; expect(r.x + r.width, `“${await b.innerText()}” fits the screen`).toBeLessThanOrEqual(page.viewportSize()!.width); }
    await bar.getByRole('group', { name: 'Choose an answer' }).getByRole('button', { name: choice, exact: true }).click();
  };

  await main.getByRole('article', { name: 'Track: Road operations' }).getByRole('listitem', { name: `Lesson: ${TITLE}` }).getByRole('button', { name: /^Start/ }).click();
  await expect(bar).toContainText('Why it matters');
  await shot('1-why');
  await bar.getByRole('button', { name: /^Start (the lesson|again)$/ }).click();
  await expect(step).toContainText('Open the Orders screen', { timeout: 20_000 });
  await page.evaluate(() => (location.hash = 'orders'));

  // the trip: km by class of road, the ends estimated
  await expect(step).toContainText('How are its roads drawn');
  await hinted('“Trips”', '“Plan trips for … orders”', '“Show on a map”', '“Simplified”');
  const day = /the day to (\d{4}-\d\d-\d\d)/.exec(await bar.getByTestId('lesson-hint').innerText())![1];
  await showMe();
  const view = main.getByLabel('Trip planning');
  await view.getByLabel(/^From/).selectOption({ label: 'Bhiwandi DC' });
  await view.getByLabel(/^Client/).selectOption({ label: 'Kestrel' });
  await view.getByLabel(/^Day/).fill(day);
  await view.getByRole('button', { name: /^Plan trips for \d+ orders?$/ }).click();
  const trip = view.getByTestId('trip').first();
  await trip.getByRole('button', { name: 'Show on a map' }).click({ timeout: 60_000 });
  const route = trip.getByTestId('trip-route');
  await expect(route).toContainText(/\d+ km (motorway|trunk|primary)/, { timeout: 60_000 });
  await expect(route).toContainText(/km at the ends estimated \(straight line × 1\.3\)/);
  await trip.getByTestId('trip-map').scrollIntoViewIfNeeded();
  await shot('2-trip');
  await expect(route).toContainText('Simplified: junctions snapped about 220 m apart, drawn as straight links');
  await answer('As straight links between junctions');
  await expect(step).toContainText('km are estimated');
  await expect(route).toBeVisible();
  await answer('The ends, between a site and a main road');

  // the lanes map: roads and town names appear close up. On a phone the lesson leaves the map no height, so the hint says
  // to close it, look and come back
  await expect(step).toContainText('open Bhiwandi DC on the lanes map');
  await hinted('“Lanes map”', '“Sites in use”', 'press Close', '“Continue”');
  await showMe();
  const map = page.getByTestId('lane-map');
  await expect(map).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
  await expect(main.getByText('Sites in use: pick one')).toBeVisible();
  if (phone) await bar.getByRole('button', { name: 'Close the lesson' }).click();
  await page.getByRole('table', { name: 'Sites' }).getByRole('button', { name: 'Bhiwandi DC' }).click();
  await expect(page.getByTestId('site-closeup')).toBeVisible();
  await page.waitForTimeout(1_200); // the map moves for 0.6 s
  // as the hint says: press + while no roads show
  for (let i = 0; i < 4 && (await page.getByTestId('lanemap-roads').innerText()).startsWith('Zoom in'); i++) {
    await map.getByRole('button', { name: 'Zoom in' }).click();
    await page.waitForTimeout(1_200);
  }
  await expect(map).toHaveAttribute('data-roads', 'drawn', { timeout: 60_000 });
  await expect(page.getByTestId('lanemap-roads')).toContainText('Main roads: India');
  await expect(map.locator('[data-testid="map-labels"] [data-kind="city"], [data-testid="map-labels"] [data-kind="capital"]').first()).toBeVisible();
  await shot('3-lanes');
  if (!phone) {
    // what the wrap says: pointing at the road lane gives its km by class of road
    const box = (await map.boundingBox())!;
    const card = page.getByTestId('lanemap-hover-road');
    // the lane leaves the site, which the close-up frames: sweep down from the top until the pointer meets it
    let met = false;
    for (let fy = 0.15; fy < 0.9 && !met; fy += 0.15)
      for (let x = 0; x < box.width && !met; x += 6) {
        await page.mouse.move(box.x + x, box.y + box.height * fy);
        met = await card.isVisible();
      }
    expect(met, 'a road lane under the pointer').toBe(true);
    await expect(card).toContainText(/Along roads [\d,]+ km: .*km (motorway|trunk|primary|secondary)/);
  }
  if (phone) {
    await page.getByRole('button', { name: 'Academy', exact: true }).first().click();
    await main.getByRole('listitem', { name: `Lesson: ${TITLE}` }).getByRole('button', { name: 'Continue' }).click();
  }
  await answer('Main roads and more town names');

  // the small map under a new place
  await expect(step).toContainText('new place in Nashik');
  await hinted('“Master data”', '“Places”');
  await showMe();
  const form = main.locator('form').filter({ has: page.getByTestId('place-map') });
  await form.getByLabel('Name').fill('Nashik');
  await main.getByRole('option', { name: /Nashik/ }).first().click();
  await expect(page.getByTestId('place-road')).toContainText(/By road to .+, the nearest site: \d+ km/, { timeout: 60_000 });
  await expect(page.getByTestId('place-map')).toHaveAttribute('data-roads', 'drawn', { timeout: 60_000 });
  await page.getByTestId('place-map').scrollIntoViewIfNeeded();
  await shot('4-place');
  await answer('The town and the main roads, not the street');
  await expect(bar.getByTestId('lesson-complete')).toBeVisible({ timeout: 30_000 });
  await shot('5-done');
  expect(app.errors).toEqual([]);
}

test('the maps lesson, step by step, on a computer', async ({ app }) => {
  test.setTimeout(300_000);
  await app.open('academy');
  await walk(app, '1440');
});

test('the maps lesson, step by step, on a phone', async ({ app }) => {
  test.setTimeout(300_000);
  await app.page.setViewportSize({ width: 390, height: 844 });
  await app.open('academy');
  await walk(app, '390');
});
