// Sharper maps (#705): close up over Maharashtra the lanes map draws Natural Earth 1:10m, India's main roads and
// labels for cities and our sites, all from files in the app's folder (no outside request); a planned trip draws
// along the roads with its km by class of road.
import { test, expect, loadDemo, WITH_3D } from './fixtures';

test.use(WITH_3D);
test.use({ viewport: { width: 1440, height: 1000 } }); // a close-up fits the window, and roads are drawn from a zoom a small one does not reach

test('lanes map close up over Maharashtra: 1:10m coast, main roads and labels, nothing from outside', async ({ app, page, site }) => {
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('network');
  const seen: string[] = [];
  page.context().on('request', (r) => /^https?:/.test(r.url()) && seen.push(r.url()));
  const outsideBefore = app.outside.length;
  await page.getByRole('button', { name: 'Lanes map', exact: true }).click();
  const map = page.getByTestId('lane-map');
  await expect(map).toHaveAttribute('data-state', /ready|failed/, { timeout: 60_000 });
  test.skip((await map.getAttribute('data-state')) === 'failed', 'no WebGL in this browser');
  // the world view: roads off, labels for our busy sites and the biggest cities
  await expect(map).toHaveAttribute('data-roads', 'off');
  await expect(page.getByTestId('lanemap-roads')).toContainText('Zoom in to see main roads');
  await expect(map.locator('[data-testid="map-labels"] [data-kind="site"]').first()).toBeVisible();

  // close up on a site in Maharashtra
  const row = page.getByRole('table', { name: 'Sites' }).locator('tbody tr').filter({ hasText: /Pune plant|Bhiwandi DC|Nhava Sheva|Mumbai airport/ }).first();
  await row.getByRole('button').click();
  await expect(page.getByTestId('site-closeup')).toBeVisible();
  await expect(map).toHaveAttribute('data-roads', 'drawn', { timeout: 60_000 });
  await expect(map).toHaveAttribute('data-scale', '10m', { timeout: 30_000 });
  expect(Number(await map.getAttribute('data-zoom'))).toBeGreaterThanOrEqual(5);
  await expect(page.getByTestId('lanemap-roads')).toContainText('Main roads: India');
  await expect(page.getByTestId('lanemap-roads')).toContainText('simplified');
  await expect(page.getByTestId('lanemap-note')).toContainText('Natural Earth 1:10 million');
  const labels = map.getByTestId('map-labels');
  await expect.poll(async () => Number(await labels.getAttribute('data-count')), { timeout: 30_000 }).toBeGreaterThan(3);
  await expect(labels.locator('[data-kind="city"], [data-kind="capital"]').first()).toBeVisible();
  // labels never overlap on screen
  const boxes = await labels.locator(':scope > div').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [r.left, r.top, r.right, r.bottom]));
  const hits = boxes.filter((a, i) => boxes.some((b, j) => j > i && a[0] < b[2] - 1 && b[0] < a[2] - 1 && a[1] < b[3] - 1 && b[1] < a[3] - 1));
  expect(hits, 'overlapping labels').toEqual([]);

  const own = new URL(site.url).origin;
  expect(seen.filter((u) => !u.startsWith(own + '/')), 'requests that left the page origin').toEqual([]);
  expect(app.outside.slice(outsideBefore)).toEqual([]);
  expect(seen.some((u) => /basemap-10m\.gz\.[0-9a-f]+\.wasm$/.test(u)), 'the 1:10m file came from the folder').toBe(true);
  expect(seen.some((u) => /roads\.gz\.[0-9a-f]+\.wasm$/.test(u)), 'the road network came from the folder').toBe(true);
  expect(app.errors).toEqual([]);
});

test('a planned trip draws along the roads, with km by class of road', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await app.open('orders');
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Generate 12 sample orders' }).click();
  for (let i = 0; i < 4; i++) await main.getByRole('button', { name: '+ 10 sample orders' }).click();
  await main.getByRole('button', { name: 'Trips', exact: true }).click();
  const view = main.getByLabel('Trip planning');
  const later = new Date(Date.now() + 8 * 864e5).toISOString().slice(0, 10);
  await view.getByLabel('Day').fill(later);
  await view.getByRole('button', { name: /^Plan trips for \d+ orders?$/ }).click();
  await expect(view.getByTestId('trip-summary')).toContainText(/\d+ trucks? instead of \d+/, { timeout: 60_000 });
  const trip = view.getByTestId('trip').first();
  await trip.getByRole('button', { name: 'Show on a map' }).click();
  const route = trip.getByTestId('trip-route');
  await expect(route).toContainText('Along the roads:', { timeout: 60_000 });
  await expect(route).toContainText(/\d+ km (motorway|trunk|primary|secondary)/);
  await expect(route).toContainText('simplified', { ignoreCase: true });
  // routed along the network: many junctions, not a straight line per leg
  expect(Number(await route.getAttribute('data-routed'))).toBeGreaterThan(0);
  expect(Number(await route.getAttribute('data-points'))).toBeGreaterThan(10);
  await expect(trip.getByTestId('trip-map')).toBeVisible();
  await trip.getByRole('button', { name: 'Hide the map' }).click();
  await expect(trip.getByTestId('trip-map')).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
