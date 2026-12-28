// Connectors (#550): in the sandbox, connect the simulated ERP's orders, map the fields the OS could not guess, test,
// save and sync twice: the first sync takes the orders and refuses two records with reasons, the second adds nothing.
import { test, expect, loadDemo } from './fixtures';

test('a simulated ERP syncs orders through a mapping, and a repeat sync adds nothing', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'data'));
  const box = page.getByTestId('connectors');
  await expect(box).toContainText('Simulated ERP');
  await expect(box).toContainText('simulated: practice records');
  const setup = box.getByTestId('connect-orders');
  await setup.getByRole('button', { name: 'Set up a connection' }).click();
  const pick = (field: string, value: string) => setup.getByLabel(`Connector field for ${field}`, { exact: true }).selectOption(value);
  await pick('PO', 'Purchasing document');
  await pick('Client', 'Sold-to party');
  await pick('Origin', 'Shipping point');
  await pick('Destination', 'Ship-to location');
  await pick('Ready', 'Material availability');
  await pick('Required', 'Requested delivery');
  await pick('Weight kg', 'Gross weight (KG)');
  await pick('Volume cbm', 'Volume (M3)');
  await setup.getByRole('button', { name: 'Test run on the sample records' }).click();
  await expect(setup).toContainText('would be taken');
  await setup.getByRole('button', { name: 'Save the connection' }).click();
  const con = box.getByTestId('connection-orders');
  await expect(con).toContainText('Simulated ERP orders');
  await con.getByRole('button', { name: 'Sync now' }).click();
  const log = con.getByLabel('Sync log for Simulated ERP orders');
  await expect(log).toContainText('2 refused');
  await expect(log).toContainText('unknown client "Nobody Ltd"');
  await con.getByRole('button', { name: 'Sync now' }).click();
  await expect(con).toContainText(/ 0 taken, \d+ already in, 2 refused/);
  await con.getByLabel('Place text in the source').fill('Shanghai Road');
  await con.getByLabel('Possible place').selectOption('CNSHA');
  await con.getByRole('button', { name: 'Save place alias' }).click();
  await expect(con).toContainText('Place alias saved for this connection.');
  await con.getByRole('button', { name: 'Pause' }).click();
  await expect(con.getByRole('button', { name: 'Sync now' })).toBeDisabled();
  expect(app.errors).toEqual([]);
});
