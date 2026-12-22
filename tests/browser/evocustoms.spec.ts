// Customs clearance (#844): with no Claude, the built-in search tunes it, it passes the same checks, a person approves it,
// and the overview says which version the expected hours come from.
import { test, expect, loadDemo } from './fixtures';

test('customs clearance is tuned without Claude, approved, and shown on what waits now', async ({ app }) => {
  test.setTimeout(180_000);
  const { page } = app;
  await page.clock.install({ time: new Date('2026-12-22T09:00:00Z') }); // the simulated year depends on the date
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'evolution'));
  const now = page.getByTestId('at-customs');
  await expect(now).toContainText('estimates from “Planned clearance time”', { timeout: 30_000 });
  await expect(now).toContainText('These are practice shipments.');
  await expect(now.getByRole('listitem').first()).toContainText(/Waited .* h, expected .* h in all/);
  await button('Test data').click();
  await page.getByLabel('World size').selectOption({ label: '1 year · ~9,000 shipments' });
  await page.getByRole('button', { name: /Generate (the|a new) world/ }).click();
  await expect(page.getByText('Built in')).toBeVisible({ timeout: 90_000 });
  await button('Versions').click();
  await button('Tune customs clearance').click();
  await expect(page.getByText(/Rewriting the customs clearance predictor: done/)).toBeVisible({ timeout: 90_000 });
  await page.getByRole('row', { name: /Tuned clearance time/ }).click();
  const impact = page.getByTestId('impact');
  await impact.getByRole('button', { name: 'Show what would change' }).click();
  await expect(impact.getByRole('table', { name: 'Who gains and who loses' })).toContainText('Clearances', { timeout: 30_000 });
  await button('Approve and ship live').click();
  await expect(page.getByText(/Watching: \d+ of 6 clearances/)).toBeVisible({ timeout: 30_000 });
  await button('Overview').click();
  await expect(page.getByTestId('descent')).toContainText(/Tuned clearance time.*Live now.*Customs clearance/s);
  await expect(now).toContainText('Expected hours are estimates from “Tuned clearance time', { timeout: 30_000 });
  for (const width of [1024, 390]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width} px`).toBeLessThanOrEqual(0);
  }
  expect(app.errors).toEqual([]);
});
