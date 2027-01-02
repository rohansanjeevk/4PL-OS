// Practice readers (#1287): in the sandbox, load two simulated samples under Sim & data and see
// the candidates each would make and what a broken reference is refused for. Nothing is written.
import { test, expect, loadDemo } from './fixtures';

test('practice readers show simulated candidates and refusal reasons', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'data'));
  const box = page.getByTestId('practice-readers');
  await expect(box).toContainText('Practice readers (simulated)');
  await expect(box).toContainText('SAP S/4HANA');
  await expect(box).toContainText('ONDC status');
  const batch = box.getByTestId('ondc-practice-batch');
  await batch.getByRole('button', { name: 'Preview practice batch' }).click();
  await expect(batch).toContainText('2 unique simulated candidates; 1 repeated candidate omitted');
  await expect(batch).toContainText('Callback 4:');
  await expect(batch).toContainText('1 simulated milestone conflict needs review');
  await expect(batch).toContainText('No alternative is selected or posted');
  await expect(batch).toContainText('2026-12-16T06:00:00.000Z');
  await expect(batch).toContainText('2026-12-16T06:01:00.000Z');
  await expect(batch).toContainText('simulated, not posted');
  await expect(box).toContainText('Container RFID');
  await expect(box).toContainText('Rail rake');
  await box.getByRole('button', { name: 'Load SAP S/4HANA sample', exact: true }).click();
  const sap = box.getByTestId('practice-reader-sap');
  await expect(sap).toContainText('Order SIM-SO-1');
  await expect(sap).toContainText('Delivery SIM-DEL-1');
  await expect(sap).toContainText('Nothing refused.');
  await expect(sap).toContainText('Refused with one reference broken on purpose');
  await box.getByRole('button', { name: 'Load Oracle OTM sample', exact: true }).click();
  const otm = box.getByTestId('practice-reader-otm');
  await expect(otm).toContainText('Planned shipment SAMPLE-REF');
  await expect(otm).toContainText('Milestone DELIVERED at INNSA');
  await box.getByRole('button', { name: 'Load Container RFID sample', exact: true }).click();
  await expect(box.getByTestId('practice-reader-container-rfid')).toContainText('Milestone ARRIVED at INNSA');
  await box.getByRole('button', { name: 'Load Rail rake sample', exact: true }).click();
  await expect(box.getByTestId('practice-reader-rail-rake')).toContainText('Rail rake SIM-RAKE-01 arrival at SIM-STATION-01');
  expect(app.errors).toEqual([]);
});
