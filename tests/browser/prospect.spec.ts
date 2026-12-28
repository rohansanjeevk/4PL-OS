// Free invoice audit for a prospect (#486): the sample prospect's files give a recovery report in the page, and a
// prospect's own CSV files do too, with the problems in them found and the rest listed.
import { test, expect } from './fixtures';

test('the sample prospect gives a recovery report, printable and as Excel', async ({ app }) => {
  const { page } = app;
  test.setTimeout(120_000);
  await app.open('audit');
  await page.getByRole('button', { name: 'Check your invoices', exact: true }).click();
  await page.getByRole('button', { name: 'Try the sample prospect' }).click();
  await expect(page.getByTestId('prospect-invoices-read')).toContainText('rows read');
  await page.getByRole('button', { name: 'Run the audit' }).click();
  const report = page.getByTestId('prospect-report');
  await expect(report).toContainText('Freight invoice audit for Kaveri Home Appliances (sample)');
  await expect(report).toContainText('Sample data');
  await expect(page.getByTestId('prospect-headline')).toContainText('recoverable');
  await expect(report.getByRole('table', { name: 'Findings' })).toContainText('Billed twice');
  await expect(report).toContainText('Charges the contract does not allow');
  await expect(report).toContainText('GST errors');
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Excel' }).click();
  expect((await dl).suggestedFilename()).toMatch(/^invoice-audit-kaveri-home-appliances-sample-\d{4}-\d{2}-\d{2}\.xlsx$/);
  expect(app.errors).toEqual([]);
});

test('a prospect’s own CSV files are audited in the page', async ({ app }) => {
  const { page } = app;
  test.setTimeout(120_000);
  await app.open('audit');
  await page.getByRole('button', { name: 'Check your invoices', exact: true }).click();
  await page.getByLabel('Prospect name').fill('Acme Imports');
  const invoices = ['Bill No,Transporter,Bill Date,LR No,From,To,Vehicle Type,Particulars,Amount,Currency', 'K/1,Konkan Roadways Pvt Ltd,05-Dec-2026,LR1,Pune,Chakan,32 ft MXL,Freight,"21,800",Rs.', 'K/1,Konkan Roadways Pvt Ltd,05-Dec-2026,LR2,Pune,Chakan,32 ft MXL,Freight,20000,Rs.', 'K/1,Konkan Roadways Pvt Ltd,05-Dec-2026,LR2,Pune,Chakan,32 ft MXL,Toll charges,900,Rs.', 'K/2,Unknown Movers,06-Dec-2026,LR9,Pune,Goa,,Freight,30000,INR'].join('\n');
  const rates = ['Carrier,Origin,Destination,Per,Equipment,Rate,Currency', 'Konkan Roadways,Pune,Chakan,trip,32 ft MXL,20000,INR'].join('\n');
  await page.getByLabel('Carrier invoices file').setInputFiles({ name: 'invoices.csv', mimeType: 'text/csv', buffer: Buffer.from(invoices) });
  await page.getByLabel('Rate cards and contracts file').setInputFiles({ name: 'rates.csv', mimeType: 'text/csv', buffer: Buffer.from(rates) });
  await expect(page.getByTestId('prospect-invoices-read')).toContainText('4 of 4 rows read');
  await page.getByRole('button', { name: 'Run the audit' }).click();
  const report = page.getByTestId('prospect-report');
  await expect(report).toContainText('Freight invoice audit for Acme Imports');
  await expect(report).not.toContainText('Sample data');
  await expect(report).toContainText('Base freight above the contract rate');
  await expect(report).toContainText('Charges the contract does not allow');
  await expect(report.getByRole('table', { name: 'Not checked' })).toContainText('No rate card for the carrier and lane');
  // the prospect's files are not kept anywhere but the page: reloading clears them
  page.on('dialog', (d) => d.accept());
  await page.reload();
  await page.getByRole('button', { name: 'Check your invoices', exact: true }).click();
  await expect(page.getByTestId('prospect-report')).toHaveCount(0);
  await expect(page.getByTestId('prospect-invoices-read')).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
