// Weather warned ahead (#418): on the demo book, a practice heavy-rain warning on Pune lists the shipments due
// through it on the radar, apart from the measured disruptions; a warning on a place none of our lanes touch does
// nothing; the lane list shows the warning; the twin's stress test offers it as a scenario with its assumption; and
// the sheet importer takes weather warnings. The matching and the window are in tests/logic/weathertest.ts.
import { test, expect, loadDemo } from './fixtures';

test('a weather warning is matched to lanes and shipments and runs in the twin', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  const main = page.locator('main');
  await page.evaluate(() => (location.hash = 'radar'));
  const wx = main.locator('section[aria-label="Weather warned ahead"]');
  await expect(wx).toBeVisible({ timeout: 30_000 });
  await expect(wx).toContainText('not measured delay');
  await expect(wx).toContainText('Forecast source: Open-Meteo');
  await expect(wx).toContainText('marked as forecasts, not official warnings');

  await wx.getByRole('button', { name: 'Add a practice warning' }).click();
  await expect(wx.getByRole('status')).toContainText('made up');
  const list = wx.getByRole('list', { name: 'Weather warnings' });
  await expect(list).toContainText('Heavy rain (orange) on Pune district');
  await expect(wx.getByRole('heading', { level: 3 })).toContainText(/Heavy rain warning \(orange\) on the Pune district road legs: \d+ shipments? due through it/);
  await expect(wx).toContainText('Lanes: ');

  // a warning on a port none of our lanes touch does nothing
  await wx.getByRole('button', { name: 'Add a warning' }).click();
  const form = wx.getByRole('form', { name: 'New weather warning' });
  await form.getByLabel('Region').fill('Hamburg port');
  await form.getByLabel('What is coming').selectOption('flood');
  const d = (days: number) => new Date(Date.now() + 5.5 * 3600_000 + days * 864e5).toISOString().slice(0, 10);
  await form.getByLabel('Valid from').fill(d(1));
  await form.getByLabel('Valid to').fill(d(2));
  await form.getByLabel('Issued by').fill('Port notice');
  await form.getByLabel('Hamburg', { exact: true }).check();
  await form.getByRole('button', { name: 'Save the warning' }).click();
  await expect(list).toContainText(/Flood \(orange\) on Hamburg port[\s\S]*touches none of our lanes or shipments/);
  await expect(wx).toContainText('so there is nothing to do');
  await expect(wx.getByTestId('weather-summary')).toContainText('Summary (simulated): 2 warnings · 0 red, 2 orange, 0 yellow · 0 under way, 2 to come · 1 on our lanes, 1 touching none ·');
  await expect(wx.getByTestId('weather-summary')).toContainText(/\d+ shipments? due through them\./);

  // the importer takes a sheet of warnings
  await wx.getByRole('button', { name: 'Import from a sheet' }).click();
  await expect(page.getByRole('radio', { name: 'Weather warnings' })).toBeVisible({ timeout: 30_000 });
  await wx.getByRole('button', { name: 'Close the import' }).click();

  // the lane list shows it
  await page.evaluate(() => (location.hash = 'network'));
  await main.getByRole('button', { name: /^Master data/ }).click();
  await main.getByRole('button', { name: /^Lanes \(/ }).click();
  await expect(main.getByRole('table', { name: 'Lanes' })).toContainText('Weather warned: heavy rain (orange) on Pune district');

  // the twin runs it as a scenario, its assumption stated
  await page.evaluate(() => (location.hash = 'twin'));
  await main.getByRole('tab', { name: 'Stress test' }).click();
  await expect(main).toContainText('Weather warned ahead');
  const row = main.locator('tbody > tr[aria-selected]').filter({ hasText: 'Heavy rain (orange) on Pune district' });
  await expect(row).toBeVisible({ timeout: 60_000 });
  await row.click();
  const detail = main.locator('section').filter({ hasText: 'What is simulated' });
  await expect(detail).toContainText('What it assumes');
  await expect(detail).toContainText('not measured');
  expect(app.errors).toEqual([]);
});
