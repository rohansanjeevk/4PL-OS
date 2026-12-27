// Emissions reporting and targets (#134): a client's report with its range, setting a target and seeing it against
// the trend, and what moving part of a lane to another mode would save. The sandbox says the figures are simulated.
import { test, expect } from './fixtures';

test('client emissions report, target and modal shift', async ({ app }) => {
  const { page } = app;
  await app.open();
  await page.getByRole('button', { name: 'Guided demo' }).click();
  await page.getByRole('button', { name: 'Load the demo data' }).click();
  await expect
    .poll(async () => {
      const m = /(\d+) shipments tracked, (\d+) delivered/.exec(await page.locator('body').innerText());
      return m ? Number(m[1]) >= 60 && Number(m[2]) >= 20 : false;
    }, { timeout: 90_000, message: 'demo data loaded' })
    .toBe(true);
  await page.getByRole('button', { name: 'Exit the guided demo' }).click();
  const main = page.locator('main');
  await page.evaluate(() => (location.hash = 'analytics'));
  await main.getByRole('button', { name: '90 days' }).click();
  await main.getByRole('button', { name: 'Emissions', exact: true }).click();
  const box = main.getByTestId('client-emissions');
  await expect(box).toContainText('Choose a client');

  // the client with a baseline: the first whose Set target button is enabled
  const values = await main.getByLabel('Client', { exact: true }).locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter(Boolean));
  let chosen = '';
  for (const v of values) {
    await main.getByLabel('Client', { exact: true }).selectOption(v);
    if (await box.getByRole('button', { name: 'Set target' }).isEnabled()) {
      chosen = v;
      break;
    }
  }
  expect(chosen, 'a client with enough deliveries for a baseline').not.toBe('');
  await expect(box).toContainText('Simulated shipments in the sandbox');
  await expect(box.getByTestId('client-co2-total')).toContainText('CO2e');
  await expect(box).toContainText(/likely .* to .* CO2e/);
  await expect(box.getByRole('table', { name: 'Emissions by mode' })).toBeVisible();
  await expect(box.getByRole('table', { name: 'Emissions by lane' })).toBeVisible();
  await expect(box.getByRole('table', { name: 'Emissions by carrier' })).toBeVisible();
  await expect(box.getByRole('img', { name: /intensity by month/ })).toBeVisible();

  await box.getByLabel('Cut intensity by').fill('30');
  await box.getByRole('button', { name: 'Set target' }).click();
  await expect(box.getByTestId('co2-target')).toContainText('Cut intensity by 30%');
  await expect(box.getByRole('button', { name: 'Replace target' })).toBeVisible();

  await box.getByRole('button', { name: '100%', exact: true }).click();
  await expect(box).toContainText('Moving freight to another mode');

  await box.getByRole('button', { name: 'Remove target' }).click();
  await expect(box).toContainText('No target set');
  expect(app.errors).toEqual([]);
});
