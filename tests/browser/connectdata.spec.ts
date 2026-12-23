// Connect your data (#1204): someone new, in an empty live workspace, goes from an unfamiliar spreadsheet to their
// shipments on the map, counted in steps; a file that cannot be read is explained and writes nothing; an import is
// found again and taken back out.
import * as XLSX from 'xlsx';
import { test, expect, WITH_3D } from './fixtures';

test.use(WITH_3D);

const D = 864e5;
const typed = (t: number) => { const d = new Date(t); return `${String(d.getUTCDate()).padStart(2, '0')}-${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]}-${d.getUTCFullYear()}`; };
const file = (name: string, rows: unknown[][], merges: string[] = []) => {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!merges'] = merges.map((m) => XLSX.utils.decode_range(m));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Report');
  return { name, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })) };
};

test('from an unfamiliar spreadsheet to the map', async ({ app }) => {
  const { page } = app;
  await app.open();
  const main = page.locator('main');
  await page.getByRole('button', { name: 'Live', exact: true }).click();
  const now = Date.now();
  const tracker = file('December tracker.xlsx', [
    ['ACME FOODS PVT LTD : tracker'],
    ['As on', typed(now)],
    ['Customer A/c', 'Job #', 'Mode of Transport', 'Port of Loading', 'Port of Discharge', 'ETD (planned)', 'ETA (planned)', 'ATD', 'Gross Wt', 'Shipping Line'],
    ['Acme Foods Pvt Ltd', 'AF-1', 'FCL', 'Nhava Sheva', 'Rotterdam', typed(now - 8 * D), typed(now + 18 * D), typed(now - 8 * D), '18,400', 'Maersk'],
    ['', 'AF-2', 'FCL', 'Mundra', 'Felixstowe', typed(now - 6 * D), typed(now + 20 * D), typed(now - 6 * D), '12.5 MT', 'Hapag-Lloyd'],
    ['', 'AF-3', 'By rail', 'Ludhiana', 'Nagpur', typed(now), typed(now + 3 * D), '', '900', 'TCI'],
    ['Total', '', '', '', '', '', '', '', '31,800', ''],
  ], ['A1:J1', 'A4:A6']);

  let steps = 0;
  const step = async (f: () => Promise<unknown>) => (steps++, await f());
  await step(() => main.getByRole('button', { name: 'Connect your data' }).first().click());
  await step(() => main.getByLabel('Your spreadsheet').setInputFiles(tracker));
  const flow = main.getByTestId('connect-file');
  await expect(flow.getByRole('heading', { level: 1 })).toHaveText('One thing the file does not say');
  await expect(flow).toContainText('header on row 3');
  await expect(flow.getByRole('button', { name: 'Bring them in' })).toBeDisabled();
  await step(() => flow.getByText('Kilograms').click());
  await expect(flow.getByRole('heading', { level: 1 })).toHaveText('2 shipments ready to bring in');
  await expect(flow.getByTestId('refused')).toContainText('rail is not a mode');
  await expect(flow.getByTestId('names')).toContainText('Felixstowe, GB');
  await step(() => flow.getByRole('button', { name: 'Bring in 2 shipments' }).click());
  await expect(main.getByTestId('connect-done')).toContainText('2 shipments are in');
  await step(() => main.getByRole('button', { name: 'See them on the map' }).click());
  await expect(main.getByTestId('livemap-summary')).toContainText('2 shipments moving', { timeout: 30_000 });
  expect(steps).toBeLessThanOrEqual(5);

  // the next file from the same place is recognised, and adds nothing twice
  await page.evaluate(() => (location.hash = 'intake'));
  await main.getByRole('button', { name: 'Connect your data' }).click();
  await main.getByLabel('Your spreadsheet').setInputFiles(tracker);
  await expect(flow).toContainText('Recognised by its columns');
  await expect(flow.getByRole('heading', { level: 1 })).toHaveText('Nothing new: 2 already here');
  await flow.getByRole('button', { name: 'Choose another file' }).click();

  // found again, and taken back out
  const imports = main.getByTestId('imports');
  await imports.getByRole('button', { name: /December tracker\.xlsx/ }).click();
  await imports.getByLabel(/Why it is taken out/).fill('Last month’s file');
  await imports.getByRole('button', { name: 'Take 2 out again' }).click();
  await expect(imports).toContainText('2 shipments from December tracker.xlsx taken out');
  await page.evaluate(() => (location.hash = 'shipments'));
  await expect(main).not.toContainText('AF-1');
  expect(app.errors).toEqual([]);
});

test('ambiguous dates are asked, a row is put right, and a bad file is explained', async ({ app }) => {
  const { page } = app;
  await app.open('intake');
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Connect your data' }).click();
  const input = main.getByLabel('Your spreadsheet');
  await input.setInputFiles({ name: 'broken.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('PK\u0003\u0004 not a workbook') });
  await expect(main.getByRole('alert')).toContainText('broken.xlsx');
  await input.setInputFiles({ name: 'notes.csv', mimeType: 'text/csv', buffer: Buffer.from('Colour,Mood\nred,good\nblue,fine\n') });
  const flow = main.getByTestId('connect-file');
  await expect(flow.getByRole('heading', { level: 1 })).toHaveText('Which column is from?');
  await expect(flow.getByRole('button', { name: 'Bring them in' })).toBeDisabled();
  await flow.getByRole('button', { name: 'Choose another file' }).click();

  await input.setInputFiles({ name: 'odd.csv', mimeType: 'text/csv', buffer: Buffer.from('Shipment no,Customer,Mode,From,To,Pickup date,Delivery date,Weight kg,Transporter\nQ1,Kestrel,Road,Pune,Nagpur,03/04/2027,05/04/2027,900,TCI Freight\nQ2,Kestrel,Road,Pune,Nagpur,06/04/2027,02/04/2027,900,TCI Freight\n') });
  await expect(flow.getByRole('heading', { level: 1 })).toHaveText('2 things the file does not say');
  await flow.getByText('3 April (day first)').click();
  await flow.getByText('5 April (day first)').click();
  await expect(flow.getByRole('heading', { level: 1 })).toHaveText('1 shipment ready to bring in');
  await expect(flow.getByTestId('refused')).toContainText('before it leaves');
  await flow.getByRole('button', { name: 'Put it right' }).click();
  await flow.getByLabel('Planned arrival, row 3').fill('09/04/2027');
  await flow.getByLabel('Planned arrival, row 3').press('Enter');
  await expect(flow.getByRole('heading', { level: 1 })).toHaveText('2 shipments ready to bring in');
  expect(app.errors).toEqual([]);
});
