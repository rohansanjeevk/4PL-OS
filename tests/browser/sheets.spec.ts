// Spreadsheets in and out (#317): sample files for scorecards, rate cards and orders import with their bad rows
// named; the rows that pass are written; an exported workbook reopens with the same figures and says the data is simulated.
import { readFileSync } from 'node:fs';
import * as XLSX from 'xlsx';
import { test, expect } from './fixtures';

test('import orders, rate cards and scorecards from Excel, and export a workbook', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await app.open();
  await page.evaluate(() => (location.hash = 'intake'));
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Orders, rates and scorecards' }).click();
  const kinds = main.getByRole('radiogroup', { name: 'What the file holds' });

  // carrier scorecards
  await kinds.getByRole('radio', { name: 'Carrier scorecards' }).click();
  await main.getByRole('button', { name: 'Try a sample file' }).click();
  await expect(main.getByLabel('Column for On time %')).toHaveValue('On time %');
  const problems = main.getByRole('table', { name: 'Problems by row' });
  await expect(problems).toContainText('between 0 and 100');
  await main.getByRole('button', { name: /^Record \d+ scorecards$/ }).click();
  await expect(main.getByText(/carrier scorecards recorded/)).toBeVisible();

  // rate cards
  await kinds.getByRole('radio', { name: 'Rate cards' }).click();
  await main.getByRole('button', { name: 'Try a sample file' }).click();
  await expect(problems).toContainText('unknown carrier "Unknown Freight Co"');
  await main.getByRole('button', { name: /^Publish \d+ rate cards$/ }).click();
  await expect(main.getByText(/rate cards published/)).toBeVisible();

  // client orders, with column names that differ from ours
  await kinds.getByRole('radio', { name: 'Client orders' }).click();
  await main.getByRole('button', { name: 'Try a sample file' }).click();
  await expect(main.getByLabel('Column for PO')).toHaveValue('PO number');
  await expect(problems).toContainText('unknown client "Nobody Ltd"');
  await main.getByRole('button', { name: /^Create \d+ orders$/ }).click();
  await expect(main.getByText(/orders created/)).toBeVisible();

  // the orders exported as a workbook
  await page.evaluate(() => (location.hash = 'orders'));
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), main.getByRole('button', { name: 'Export to Excel' }).first().click()]);
  expect(download.suggestedFilename()).toMatch(/^orders-\d{4}-\d{2}-\d{2}\.xlsx$/);
  const wb = XLSX.read(readFileSync((await download.path())!), { type: 'buffer' });
  const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, blankrows: true, defval: null });
  expect(String(rows[2][0])).toMatch(/^Simulated data/);
  expect(rows[5]).toContain('Weight kg');
  expect(typeof rows[6][8]).toBe('number');

  // the published rate cards are on record, with their own export
  await page.evaluate(() => (location.hash = 'audit'));
  await main.getByRole('button', { name: /^Rate cards \(\d+\)$/ }).click();
  await expect(main.getByRole('button', { name: 'Export to Excel' })).toBeVisible();
  expect(app.errors).toEqual([]);
});
