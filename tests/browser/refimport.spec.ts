// Reference data from a spreadsheet (#371): in the live workspace an admin opens Master data → Import from Excel,
// loads clients, carriers and sites from CSV, sees the problems by row and the counts before writing, and the
// records appear in Master data. A second import of the same file leaves everything alone.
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

  await main.getByRole('button', { name: 'Close the import' }).click();
  await main.getByRole('button', { name: /^Places/ }).click();
  await expect(main).toContainText('Chakan DC');
  await expect(main).toContainText('Precision Castings');
  await main.getByRole('button', { name: /^Carriers and partners/ }).click();
  await expect(main).toContainText('Konkan Roadways');
  expect(app.errors).toEqual([]);
});
