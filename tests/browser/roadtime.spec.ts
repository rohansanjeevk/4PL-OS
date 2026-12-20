// Road transit times (#459): Orders → Trips shows each stop's time in parts (driving, rest stops, waiting for city
// no-entry hours) with the assumptions; sample no-entry hours are added and labelled sample; a window typed in for a
// stop's city makes that stop wait and arrive later.
import { test, expect } from './fixtures';

test('trip times show driving, stops and the wait for a city no-entry window', async ({ app }) => {
  const { page } = app;
  test.setTimeout(150_000);
  await app.open('orders');
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Generate 12 sample orders' }).click();
  for (let i = 0; i < 4; i++) await main.getByRole('button', { name: '+ 10 sample orders' }).click();
  await main.getByRole('button', { name: 'Trips', exact: true }).click();
  const view = main.getByLabel('Trip planning');
  const later = new Date(Date.now() + 8 * 864e5).toISOString().slice(0, 10);
  await view.getByLabel('Day').fill(later);

  // the settings, with the defaults said to be assumptions; sample windows labelled sample
  const rt = view.getByTestId('road-time');
  await rt.locator('summary').click();
  await expect(rt).toContainText('assumed: no admin has set these yet');
  await expect(rt).toContainText('None on file');
  await rt.getByRole('button', { name: 'Add sample no-entry hours' }).click();
  const table = rt.getByRole('table', { name: 'No-entry windows' });
  await expect(table).toContainText('Mumbai (sample)');
  await expect(table).toContainText('sample');

  // plan: each stop's time in parts, and the assumptions
  const plan = view.getByRole('button', { name: /^Plan trips for \d+ orders?$/ });
  await plan.click();
  await expect(view.getByTestId('trip-summary')).toContainText(/\d+ trucks? instead of \d+/, { timeout: 60_000 });
  await expect(view.getByTestId('trip-timing')).toContainText('Times are estimates');
  const trip = view.getByTestId('trip').first();
  await expect(trip.getByTestId('stop-parts').first()).toContainText('driving');

  // a window typed in for the first stop's city, all day for every size: that stop now waits for it
  const place = (await trip.locator('tbody tr').first().locator('td').nth(1).textContent())!.trim();
  const form = rt.getByRole('form', { name: 'No-entry window' });
  await form.getByLabel('City').fill('Test city');
  await form.getByLabel('Centre').selectOption({ label: place });
  await form.getByLabel('Radius km').fill('5');
  await form.getByLabel('No entry from').fill('00:00');
  await form.getByLabel('No entry to').fill('23:59');
  await form.getByLabel('Applies to light trucks').check();
  await form.getByLabel('Source of the rule').fill('Test notice');
  await form.getByRole('button', { name: 'Add no-entry hours' }).click();
  await expect(table).toContainText('Test city');
  await plan.click();
  await expect(view.getByTestId('trip-timing')).toContainText(/\d+ city no-entry windows on file/, { timeout: 60_000 });
  await expect(view.getByTestId('stop-parts').filter({ hasText: 'waiting for Test city no-entry hours' }).first()).toContainText('may enter from');
  expect(app.errors).toEqual([]);
});
