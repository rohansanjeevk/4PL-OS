// Carrier invoices as PDFs in the free audit (#1349), made-up invoices only: read in the page, checked and corrected by a
// person, and only then audited; a row left out never reaches the report, and a file that cannot be read says why.
import { test, expect } from './fixtures';
import { pdfFromPages, type Drawn } from '../../src/kernel/prospectpdfsample';

const page = (...rows: [number, ...[number, string][]][]): Drawn[] => rows.flatMap(([y, ...cells]) => cells.map(([x, t]) => ({ t, x: Math.abs(x), y, right: x < 0, size: y < 60 ? 16 : 9 })));
const INVOICE = pdfFromPages([
  page(
    [40, [40, 'Konkan Roadways Pvt Ltd']],
    [80, [40, 'Invoice No: K/1'], [330, 'Invoice Date: 05-Dec-2026']],
    [110, [40, 'LR No'], [110, 'From'], [180, 'To'], [250, 'Vehicle Type'], [340, 'Particulars'], [-555, 'Amount (Rs.)']],
    [124, [40, 'LR0001'], [110, 'Pune'], [180, 'Chakan'], [250, '32 ft MXL'], [340, 'Freight'], [-555, '21,800.00']],
    [138, [40, 'LR0002'], [110, 'Pune'], [180, 'Chakan'], [250, '32 ft MXL'], [340, 'Freight'], [-555, '20,000.00']],
    [152, [40, 'LR0002'], [110, 'Pune'], [180, 'Chakan'], [250, '32 ft MXL'], [340, 'Toll charges'], [-555, '900.00']],
    [180, [340, 'Total'], [-555, '42,700.00']],
  ),
]);
const pdf = (name: string, bytes: Uint8Array) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from(bytes) });
const RATES = ['Carrier,Origin,Destination,Per,Equipment,Rate,Currency', 'Konkan Roadways,Pune,Chakan,trip,32 ft MXL,20000,INR'].join('\n');
// with another charge in it, a rate file is a list of charges, and one it leaves out has no basis (#1628)
const RATES_LISTED = ['Carrier,Origin,Destination,Charge,Per,Equipment,Rate,Currency', 'Konkan Roadways,Pune,Chakan,Freight,trip,32 ft MXL,20000,INR', 'Konkan Roadways,Pune,Chakan,Loading,trip,,500,INR'].join('\n');

test('a PDF invoice is read, confirmed by a person and audited; a row left out is not', async ({ app }) => {
  const { page: p } = app;
  test.setTimeout(120_000);
  await app.open('audit');
  await p.getByRole('button', { name: 'Check your invoices', exact: true }).click();
  await p.getByLabel('Rate cards and contracts file').setInputFiles({ name: 'rates.csv', mimeType: 'text/csv', buffer: Buffer.from(RATES) });
  await p.getByLabel('Carrier invoices file').setInputFiles([pdf('konkan.pdf', INVOICE), pdf('broken.pdf', new TextEncoder().encode('not a pdf'))]);
  const review = p.getByRole('region', { name: 'Check the PDF invoices' });
  await expect(review).toContainText('The rows add up to the invoice total', { timeout: 60_000 });
  await expect(review.getByTestId('pdf-file').filter({ hasText: 'broken.pdf' })).toContainText('Not read. This file is not a PDF that can be opened');
  await expect(review.getByLabel('Amount, row 1')).toHaveValue('21,800.00');
  await expect(review.getByLabel('Shipment reference, row 3')).toHaveValue('LR0002');

  // nothing is audited before the rows are confirmed
  const run = p.getByRole('button', { name: 'Run the audit' });
  await expect(run).toBeDisabled();
  await expect(p.getByTestId('prospect-invoices-read')).toHaveCount(0);

  // a row with something missing holds the confirmation until it is put right or left out
  await review.getByLabel('Amount, row 1').fill('');
  await expect(review.getByRole('button', { name: 'Confirm 3 rows' })).toBeDisabled();
  await expect(review).toContainText('Enter the amount.');
  await review.getByLabel('Amount, row 1').fill('21,800.00');
  await review.getByLabel('Use row 3').uncheck();
  await review.getByRole('button', { name: 'Confirm 2 rows' }).click();
  await expect(p.getByTestId('prospect-invoices-read')).toContainText('konkan.pdf: 2 of 2 rows read');
  await run.click();
  const report = p.getByTestId('prospect-report');
  await expect(report).toContainText('Base freight above the contract rate');
  await expect(report).toContainText('konkan.pdf, page 1');
  await expect(report).not.toContainText('Toll');

  // ticked again, the toll is not checked: a rate file with freight only does not say it was not agreed
  await p.getByRole('button', { name: 'See or change the rows' }).click();
  await review.getByLabel('Use row 3').check();
  await review.getByRole('button', { name: 'Confirm 3 rows' }).click();
  await expect(report).toHaveCount(0);
  await run.click();
  await expect(report.getByRole('table', { name: 'Not checked' })).toContainText('Your rate file doesn’t mention “Toll charges”');
  await expect(report.getByRole('table', { name: 'Not checked' })).toContainText('₹900');
  await expect(report.getByText('Charges the contract does not allow', { exact: true })).toHaveCount(0);

  // the rates are for freight only: the toll is a finding once a person says that is all that was agreed
  await p.getByTestId('lists-all').getByRole('button', { name: 'Yes', exact: true }).click();
  await run.click();
  await expect(report.getByText('Charges the contract does not allow', { exact: true })).toHaveCount(1);

  // against a file that lists other charges too, the toll is a finding
  await p.getByLabel('Rate cards and contracts file').setInputFiles({ name: 'rates-listed.csv', mimeType: 'text/csv', buffer: Buffer.from(RATES_LISTED) });
  await expect(p.getByTestId('prospect-rates-read')).toContainText('rates-listed.csv: 2 of 2 rows read');
  await run.click();
  await expect(report).toContainText('Toll charges');
  await expect(report.getByText('Charges the contract does not allow', { exact: true })).toHaveCount(1);
  expect(app.errors).toEqual([]);
});

test('the sample PDF invoices open for checking and stay marked as sample data', async ({ app }) => {
  const { page: p } = app;
  test.setTimeout(120_000);
  await app.open('audit');
  await p.getByRole('button', { name: 'Check your invoices', exact: true }).click();
  await p.getByRole('button', { name: 'Try sample PDF invoices' }).click();
  const review = p.getByRole('region', { name: 'Check the PDF invoices' });
  await expect(review.getByTestId('pdf-file').first()).toContainText('sample-', { timeout: 60_000 });
  await review.getByRole('button', { name: /^Confirm \d+ rows$/ }).click();
  await p.getByRole('button', { name: 'Run the audit' }).click();
  await expect(p.getByTestId('prospect-report')).toContainText('Sample data');
  await expect(p.getByTestId('prospect-headline')).toContainText('recoverable');
  expect(app.errors).toEqual([]);
});
