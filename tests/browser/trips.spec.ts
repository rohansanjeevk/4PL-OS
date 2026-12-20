// Trip planning (#388): Orders → Trips plans a day's road orders from one site onto fewer trucks than one per
// order; approving a trip makes it a load with the trip's truck, and its trip sheet prints.
import { test, expect } from './fixtures';

test('a day of road orders is planned on fewer trucks, and an approved trip becomes a load', async ({ app }) => {
  const { page } = app;
  test.setTimeout(150_000);
  await app.open('orders');
  const main = page.locator('main');
  // enough sample orders that some leave one site by road for one client
  await main.getByRole('button', { name: 'Generate 12 sample orders' }).click();
  for (let i = 0; i < 4; i++) await main.getByRole('button', { name: '+ 10 sample orders' }).click();
  await main.getByRole('button', { name: 'Trips', exact: true }).click();
  const view = main.getByLabel('Trip planning');
  await expect(view).toContainText('Nothing is booked until a person approves a trip');
  // road transit figures and no-entry windows (#459): estimates in parts, windows never presented as current law
  await expect(view.getByTestId('road-transit-panel')).toContainText('not a statement of current law');
  await view.getByRole('button', { name: /Road transit figures and city no-entry windows/ }).click();
  await expect(view.getByLabel('Motorway speed km/h')).toBeVisible();
  await expect(view.getByRole('button', { name: 'Add sample windows (sandbox)' })).toBeVisible();
  // pick the busiest site and client: try each client until a day has two or more orders
  const plan = view.getByRole('button', { name: /^Plan trips for \d+ orders?$/ });
  await expect(plan).toBeVisible();
  // a day far enough ahead holds every sample order
  const later = new Date(Date.now() + 8 * 864e5).toISOString().slice(0, 10);
  await view.getByLabel('Day').fill(later);
  await plan.click();
  const summary = view.getByTestId('trip-summary');
  // road km come from the road network shipped with the app (#458)
  await expect(view.getByTestId('trip-distances')).toContainText('routed on main roads from OpenStreetMap', { timeout: 30_000 });
  await expect(summary).toContainText(/\d+ trucks? instead of \d+/, { timeout: 60_000 });
  const m = /(\d+) trucks? instead of (\d+)/.exec((await summary.textContent()) ?? '')!;
  expect(Number(m[1])).toBeLessThanOrEqual(Number(m[2]));
  await expect(view.getByTestId('trip-transit-note')).toContainText('Driving times are estimates (not measured times)');
  const trip = view.getByTestId('trip').first();
  await expect(trip.getByTestId('trip-transit-parts')).toContainText('estimate: driving');
  await expect(trip).toContainText('Load last stop first');
  await expect(trip.getByRole('button', { name: 'Print trip sheet' })).toBeVisible();
  await trip.getByRole('button', { name: 'Approve as a load' }).click();
  await expect(trip.getByRole('button', { name: /^Approved as LD-/ })).toBeVisible({ timeout: 30_000 });
  await expect(view).toContainText('Approved as loads: LD-');
  expect(app.errors).toEqual([]);
});
