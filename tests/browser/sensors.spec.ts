// Cargo sensor screens (#197): practice readings in the sandbox, a client's limits, a shipment's readings charted
// against them, and a shipment's own limits set and cleared.
import { test, expect, loadDemo } from './fixtures';

test('cargo sensors: sample readings, client limits, a shipment charted and its own limits', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'data'));
  const desk = page.getByTestId('sensor-limits');
  await expect(desk).toContainText('No client has limits yet.');
  await desk.getByRole('button', { name: 'Add sample readings' }).click();
  await expect(desk.getByRole('status')).toContainText(/practice readings written\. They are simulated and stay in the sandbox\./, { timeout: 60_000 });
  const row = desk.getByTestId('sensor-limits-row').filter({ hasText: 'Aurum Pharma' });
  await expect(row).toContainText('2 to 8 °C');
  await expect(row).toContainText('door closed in transit');
  await expect(desk.getByTestId('sensor-summary')).toContainText(/shipments? with readings from \d+ trackers?/);
  await expect(desk.getByTestId('sensor-summary')).toContainText('judged against limits');
  await expect(desk.getByTestId('sensor-summary')).toContainText('practice readings are simulated');

  await page.evaluate(() => (location.hash = 'shipments'));
  const main = page.locator('main');
  await main.getByLabel('Client').selectOption('AUR');
  // the sample goes on the dozen most recently started Aurum shipments: those still under way, which come last
  // by predicted arrival, so show active ones only, latest arrival first, and open rows until one has readings
  await main.getByRole('group', { name: 'Risk' }).getByRole('button', { name: 'Active', exact: true }).click();
  const predicted = main.getByRole('columnheader', { name: /^Predicted ETA/ });
  await predicted.click();
  await expect(predicted).toHaveAttribute('aria-sort', 'descending');
  const aside = page.getByRole('complementary', { name: /^Shipment / });
  const sec = aside.getByTestId('shipment-sensors');
  const rows = main.locator('tbody tr');
  await expect(rows.first()).toBeVisible();
  const refs = await rows.locator('td:first-child').allInnerTexts();
  let found = false;
  for (const ref of refs) {
    await main.getByRole('cell', { name: ref, exact: true }).first().click();
    // read the section only once the panel shows the shipment just clicked
    await expect(page.getByRole('complementary', { name: `Shipment ${ref}`, exact: true })).toBeVisible();
    await expect(sec).toBeVisible();
    found = /\d+ readings from SIM-/.test(await sec.innerText());
    if (found) break;
  }
  expect(found, 'an Aurum shipment with sample readings').toBe(true);
  await expect(sec.getByTestId('sensor-practice-last')).toContainText('Practice tracker history');
  await expect(sec.getByTestId('sensor-practice-last')).toContainText('SIM-');
  await expect(sec.getByTestId('sensor-practice-last')).toContainText('longest interval between consecutive distinct sample readings');
  await expect(sec.getByTestId('sensor-practice-last')).toContainText('do not establish an outage');
  await expect(sec).toContainText('practice readings, not real');
  await expect(sec.getByTestId('sensor-limits-source')).toContainText("Aurum Pharma's limits");
  await expect(sec.locator('[data-testid="sensor-chart"][data-measure="temp"]')).toBeVisible();
  await expect(sec.locator('[data-testid="sensor-chart"][data-measure="temp"]')).toContainText('allowed 2 to 8 °C');

  await sec.getByRole('button', { name: 'Set limits for this shipment' }).click();
  await sec.getByLabel('Lowest temperature').fill('0');
  await sec.getByLabel('Highest temperature').fill('30');
  await sec.getByRole('button', { name: 'Save limits' }).click();
  await expect(sec.getByRole('status')).toContainText('Limits saved for this shipment');
  await expect(sec.getByTestId('sensor-limits-source')).toContainText("this shipment's own limits", { timeout: 15_000 });
  // only the temperature chart: the shipment keeps the client's other limits (door closed in transit), so a sample
  // door opening is still drawn as an excursion on the door strip
  await expect(sec.locator('[data-testid="sensor-chart"][data-measure="temp"] [data-testid="sensor-excursion"]')).toHaveCount(0);

  await sec.getByRole('button', { name: "Clear this shipment's limits" }).click();
  await expect(sec.getByRole('status')).toContainText("follows Aurum Pharma's limits again");
  await expect(sec.getByTestId('sensor-limits-source')).toContainText("Aurum Pharma's limits", { timeout: 15_000 });
  // linking trackers and ingest keys need the team database (#239): the artifact shows neither
  await expect(sec.getByTestId('sensor-trackers')).toHaveCount(0);
  await expect(page.getByTestId('sensor-keys')).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

test('a bad limit is refused with a reason and nothing is saved', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'data'));
  const desk = page.getByTestId('sensor-limits');
  await desk.getByLabel('Set limits for').selectOption('KES');
  await desk.getByLabel('Lowest temperature').fill('9');
  await desk.getByLabel('Highest temperature').fill('8');
  await desk.getByRole('button', { name: 'Save limits' }).click();
  await expect(desk.getByRole('status')).toContainText('The lowest temperature must be below the highest.');
  await expect(desk.getByTestId('sensor-limits-row')).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
