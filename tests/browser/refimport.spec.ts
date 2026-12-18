// Reference data from a spreadsheet (#371): in the live workspace an admin opens Master data → Import from Excel,
// loads clients, carriers and sites from CSV, sees the problems by row and the counts before writing, and the
// records appear in Master data. A second import of the same file leaves everything alone. Lanes come one row per
// leg; a whole workbook brings new sites and the lanes between them in one run.
import * as XLSX from 'xlsx';
import { test, expect } from './fixtures';

const csv = (rows: string[][]) => Buffer.from(rows.map((r) => r.join(',')).join('\n'));

test('import clients, carriers and sites from a spreadsheet into the live workspace', async ({ app }) => {
  const { page } = app;
  test.setTimeout(120_000);
  await app.open();
  await page.getByRole('button', { name: 'Live', exact: true }).click();
  await page.evaluate(() => (location.hash = 'network'));
  const main = page.locator('main');
  await main.getByRole('button', { name: /^Master data/ }).click();
  await main.getByRole('button', { name: 'Import from Excel' }).click();
  const imp = main.getByRole('region', { name: 'Import from Excel' });
  const kinds = imp.getByRole('radiogroup', { name: 'What the file holds' });
  await expect(kinds.getByRole('radio', { name: 'Clients' })).toHaveAttribute('aria-checked', 'true');
  await expect(imp.getByRole('button', { name: 'Download a blank template' })).toBeVisible();

  // clients
  const clients = csv([['Customer', 'Display name', 'Tier'], ['Harbourline Foods Pvt Ltd', 'Harbourline', 'premium'], ['Saffron Textiles', '', ''], ['Q', '', 'gold']]);
  await imp.getByLabel('Spreadsheet file').setInputFiles({ name: 'clients.csv', mimeType: 'text/csv', buffer: clients });
  await expect(imp.getByLabel('Column for Client name')).toHaveValue('Customer');
  await expect(imp.getByRole('table', { name: 'Problems by row' })).toContainText('service level "gold" is not standard or premium');
  await expect(imp).toContainText('2 to add, 0 to change, 0 left alone, from 3 rows');
  await imp.getByRole('button', { name: 'Write 2 clients' }).click();
  await expect(imp.getByRole('status')).toContainText('2 added, 0 changed, 0 left alone');
  await expect(main.getByRole('table').last()).toContainText('Harbourline Foods Pvt Ltd');

  // the same file again: nothing to write
  await imp.getByLabel('Spreadsheet file').setInputFiles({ name: 'clients.csv', mimeType: 'text/csv', buffer: clients });
  await expect(imp).toContainText('0 to add, 0 to change, 2 left alone, from 3 rows');

  // carriers: a supplier row is sent to the sites sheet
  await kinds.getByRole('radio', { name: 'Carriers and warehouses' }).click();
  await imp.getByLabel('Spreadsheet file').setInputFiles({ name: 'carriers.csv', mimeType: 'text/csv', buffer: csv([['Carrier name', 'Type', 'SCAC'], ['Konkan Roadways', 'road haulier', 'KRW'], ['Precision Castings', 'supplier', '']]) });
  await expect(imp.getByRole('table', { name: 'Problems by row' })).toContainText('put this row on the sites sheet');
  await imp.getByRole('button', { name: 'Write 1 carriers and warehouses' }).click();
  await expect(imp.getByRole('status')).toContainText('1 added');

  // sites, with the supplier as a plant
  await kinds.getByRole('radio', { name: 'Sites and suppliers' }).click();
  await imp.getByLabel('Spreadsheet file').setInputFiles({ name: 'sites.csv', mimeType: 'text/csv', buffer: csv([['Site name', 'Type', 'Code', 'Country', 'Lat', 'Lon'], ['Chakan DC', 'distribution centre', 'IN-CHK-01', 'IN', '18.76', '73.86'], ['Precision Castings', 'supplier', 'IN-PCS-01', 'IN', '22.31', '73.18']]) });
  await imp.getByRole('button', { name: 'Write 2 sites' }).click();
  await expect(imp.getByRole('status')).toContainText('2 added');

  // lanes, one row per leg, between a new site and a built-in one
  await kinds.getByRole('radio', { name: 'Lanes' }).click();
  await imp.getByLabel('Spreadsheet file').setInputFiles({ name: 'lanes.csv', mimeType: 'text/csv', buffer: csv([['Lane id', 'Lane name', 'Leg', 'Mode', 'From', 'To', 'Transit hours'], ['PCS-NSA', 'Precision Castings to Nhava Sheva', '1', 'road', 'IN-PCS-01', 'INNSA', '9'], ['LOOP', 'Goes nowhere', '1', 'road', 'BHW', 'BHW', '5']]) });
  await expect(imp.getByRole('table', { name: 'Problems by row' })).toContainText('lane LOOP');
  await imp.getByRole('button', { name: 'Write 1 lanes' }).click();
  await expect(imp.getByRole('status')).toContainText('1 added');

  // a whole workbook: a new site and a lane to it, in one run
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Name', 'Type', 'Code', 'Country', 'Latitude', 'Longitude'], ['Ranjangaon plant', 'plant', 'IN-RJN-01', 'IN', 18.75, 74.25]]), 'Sites');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Lane id', 'Lane name', 'Leg', 'Mode', 'From', 'To', 'Transit hours'], ['RJN-CHK', 'Ranjangaon to Chakan', 1, 'road', 'IN-RJN-01', 'IN-CHK-01', 3]]), 'Lanes');
  await kinds.getByRole('radio', { name: 'Whole workbook' }).click();
  await imp.getByLabel('Workbook file').setInputFiles({ name: 'network.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })) });
  await expect(imp.getByRole('table', { name: 'Sheets' })).toContainText('Sites and suppliers');
  await expect(imp).toContainText('no problems found');
  await imp.getByRole('button', { name: 'Write 2 records' }).click();
  await expect(imp.getByRole('status')).toContainText('lanes 1 added');

  await main.getByRole('button', { name: 'Close the import' }).click();
  await main.getByRole('button', { name: /^Places/ }).click();
  await expect(main).toContainText('Chakan DC');
  await expect(main).toContainText('Precision Castings');
  await main.getByRole('button', { name: /^Carriers and partners/ }).click();
  await expect(main).toContainText('Konkan Roadways');
  await main.getByRole('button', { name: /^Lanes \(\d+\)$/ }).click();
  await expect(main).toContainText('Ranjangaon to Chakan');
  await expect(main).toContainText('Precision Castings to Nhava Sheva');
  expect(app.errors).toEqual([]);
});
