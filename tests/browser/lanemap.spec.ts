// Lanes map (#316): Network → Lanes map draws a MapLibre map of the network's lanes and sites on a basemap that
// ships in the artifact folder. While it loads and draws, no request leaves the page's origin: no tile server,
// no glyphs, no sprites, no CDN. MapLibre and its basemap come in their own files, only when the tab opens.
// Picking a site shows it close up (#333) without any request either.
import { test, expect, loadDemo, WITH_3D } from './fixtures';

test.use(WITH_3D);

test('lanes map: lanes and sites on a bundled basemap, with no outside request', async ({ app, page, site }) => {
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('network');
  await expect(page.getByRole('button', { name: 'Lanes map', exact: true })).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.waitForTimeout(1000);

  // from here on, record every request the page, its workers or the browser context makes
  const seen: string[] = [];
  const own = new URL(site.url).origin;
  const record = (u: string) => {
    if (/^https?:/.test(u)) seen.push(u);
  };
  page.context().on('request', (r) => record(r.url()));
  page.on('worker', (w) => record(w.url()));
  const outsideBefore = app.outside.length;

  const clicked = Date.now();
  await page.getByRole('button', { name: 'Lanes map', exact: true }).click();
  const map = page.getByTestId('lane-map');
  await expect(map).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
  // drawn within a time budget (#452): its files, MapLibre's worker and the basemap, then the first idle frame
  const readyMs = Date.now() - clicked;
  console.log(`lanes map ready in ${readyMs} ms`);
  expect(readyMs, 'lanes map ready within 15 s of the click').toBeLessThan(15_000);
  await expect(map.locator('canvas')).toHaveCount(1);
  await expect(page.getByRole('table', { name: 'Lanes' }).locator('tbody tr').first()).toBeVisible();
  await expect(map.locator('canvas')).toBeVisible();
  // the map fills its pane: MapLibre's stylesheet once left it 0 px tall, a blank area (#366)
  const box = await map.boundingBox();
  expect(box && box.height > 300 && box.width > 300, `map box ${JSON.stringify(box)}`).toBeTruthy();
  await expect(page.getByTestId('lanemap-summary')).toContainText(/\d+ lanes? · \d+ sites? in use of \d+ in the catalogue/);
  await expect(page.getByRole('table', { name: 'Lanes' })).toContainText('Ocean');
  await expect(page.getByTestId('lanemap-note')).toContainText('Simulated');
  await expect(page.getByTestId('lanemap-note')).toContainText('no map service is contacted');
  // the site labels are page elements, not map text (which would need a font file)
  await expect(map.locator('[data-testid="map-labels"] [data-kind="site"]').first()).toBeVisible();

  // pick a lane: the map moves to it and settles again
  await page.getByRole('table', { name: 'Lanes' }).locator('tbody tr').first().click();
  await page.waitForTimeout(1500);
  await expect(map).toHaveAttribute('data-state', 'ready');

  // pick the busiest site (#333): its close-up lists what is there now and its lanes in and out
  await page.getByRole('table', { name: 'Sites' }).locator('tbody tr').first().getByRole('button').click();
  const close = page.getByTestId('site-closeup');
  await expect(close).toBeVisible();
  await expect(close).toContainText(/Here now: \d+/);
  await expect(close).toContainText(/On the way in: \d+/);
  await expect(close.getByRole('table', { name: /Arriving|Leaving/ }).first()).toBeVisible();
  await expect(close).toContainText('berths, terminals and the yard are not drawn');
  await page.waitForTimeout(1500);
  await expect(map).toHaveAttribute('data-state', 'ready');
  await close.getByRole('button', { name: /Back to all lanes/ }).click();
  await expect(page.getByRole('table', { name: 'Lanes' })).toBeVisible();

  // the hexagon heatmap (#445): H3 and Turf arrive in their own file only when the layer is switched on
  expect(seen.some((u) => /\/spatial\.[0-9a-f]+\.js$/.test(u)), 'the spatial file waits for the hexagon layer').toBe(false);
  await page.getByTestId('lanemap-hex').selectOption('ships');
  const legend = page.getByTestId('lanemap-hex-legend');
  await expect(legend).toContainText('Shipments now per hexagon');
  await expect(legend).toContainText(/\d+ shipments? in \d+ hexagons?, each about \d+ km across/, { timeout: 30_000 });
  await page.getByTestId('lanemap-hex').selectOption('exceptions');
  await expect(legend).toContainText('Open exceptions per hexagon');
  await expect(legend).toContainText(/open exceptions? in \d+ hexagons?|No open exceptions to place/, { timeout: 30_000 });
  await page.waitForTimeout(1000);
  await expect(map).toHaveAttribute('data-state', 'ready');
  expect(seen.some((u) => /\/spatial\.[0-9a-f]+\.js$/.test(u)), 'the spatial file came in its own file').toBe(true);
  await page.getByTestId('lanemap-hex').selectOption('off');
  await expect(legend).toHaveCount(0);

  const leaving = seen.filter((u) => !u.startsWith(own + '/'));
  expect(leaving, 'requests that left the page origin while the map drew').toEqual([]);
  expect(app.outside.slice(outsideBefore), 'outside requests while the map drew').toEqual([]);
  expect(seen.some((u) => /\/LaneMap\.[0-9a-f]+\.js$/.test(u)), 'the map came in its own file').toBe(true);
  expect(seen.some((u) => /maplibre-gl-worker\.[0-9a-f]+\.(m?js)$/.test(u)), 'the map worker came from the folder').toBe(true);
  expect(app.errors).toEqual([]);
});

// A page opened before a redeploy asks for the map's file under a name that has since changed, and the host
// answers with the app's page instead (#452). The screen says so and offers a reload; the rest of the app stays.
test('lanes map: a file that does not arrive leaves the app usable, with a reload', async ({ app, page }) => {
  test.setTimeout(120_000);
  await page.route(/\/LaneMap[.-][^/]*\.js$/, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html></html>' }));
  await loadDemo(app);
  await app.open('network');
  await page.getByRole('button', { name: 'Lanes map', exact: true }).click();
  const failed = page.getByTestId('screen-failed');
  await expect(failed).toContainText('This screen could not load', { timeout: 30_000 });
  await expect(failed).toContainText('Reload to get the current version');
  await expect(failed.getByRole('button', { name: 'Reload' })).toBeVisible();
  await expect(page.locator('main')).toBeVisible();
  // the rest of the network screen and the other screens still work
  await page.locator('main').getByRole('button', { name: 'Map', exact: true }).click();
  // the live map (#845), or its sketch where the browser has no WebGL
  await expect(page.getByRole('region', { name: /Map of active shipments/ }).or(page.getByRole('img', { name: /Map of active shipments/ }))).toBeVisible();
  await page.evaluate(() => (location.hash = 'shipments'));
  await expect(page.locator('main')).toBeVisible();
  await expect(page.getByTestId('screen-failed')).toHaveCount(0);
  await expect(page.locator('main')).not.toBeEmpty();
  // the only errors are the browser's and React's reports of the file that did not load
  const other = app.errors.filter((e) => !/LaneMap|module script|dynamically imported module|MIME type/i.test(e));
  expect(other).toEqual([]);
});
