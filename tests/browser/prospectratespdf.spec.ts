// Rate agreements as PDFs in the free audit (#1402), made-up agreements only: read in the page, asked about, corrected and
// confirmed by a person, and only then audited; a file that cannot be read says why, and nothing is sent anywhere.
import { readFileSync } from 'node:fs';
import { test, expect } from './fixtures';
import { pdfFromPages, type Drawn } from '../../src/kernel/prospectpdfsample';

const lines = (...rows: (string | [number, string][])[]): Drawn[] => rows.flatMap((l, i) => (typeof l === 'string' ? [{ t: l, x: 40, y: 60 + i * 20 }] : l.map(([x, t]) => ({ t, x, y: 60 + i * 20 }))));
const AGREEMENT = pdfFromPages([lines('Transporter: Konkan Roadways', 'Valid from 1 April 2026 to 31 March 2027. All rates are per trip.', [[40, 'From'], [140, 'To'], [240, 'Vehicle type'], [360, 'Rate']], [[40, 'Pune'], [140, 'Chakan'], [240, '32 ft MXL'], [360, '20,000']], '', 'Toll may be charged as announced by the carrier.')]);
const pdf = (name: string, bytes: Uint8Array) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from(bytes) });
const INVOICES = ['Invoice No,Carrier,Invoice Date,LR No,From,To,Vehicle Type,Particulars,Amount,Currency', 'K/1,Konkan Roadways,05-Dec-2026,LR1,Pune,Chakan,32 ft MXL,Freight,21800,INR', 'K/1,Konkan Roadways,05-Dec-2026,LR1,Pune,Chakan,32 ft MXL,Toll charges,900,INR'].join('\n');

test('a PDF agreement is read, asked about, confirmed by a person and audited, and nothing is sent', async ({ app }) => {
  const { page: p } = app;
  test.setTimeout(120_000);
  await app.open('audit');
  await p.getByRole('button', { name: 'Prospect audit', exact: true }).click();
  const sent: string[] = [];
  p.on('request', (r) => {
    if (r.method() !== 'GET' || r.postData()) sent.push(`${r.method()} ${r.url()}`);
  });
  await p.getByLabel('Carrier invoices file').setInputFiles({ name: 'invoices.csv', mimeType: 'text/csv', buffer: Buffer.from(INVOICES) });
  await p.getByLabel('Rate cards and contracts file').setInputFiles([pdf('konkan-rates.pdf', AGREEMENT), pdf('broken.pdf', new TextEncoder().encode('not a pdf'))]);
  const review = p.getByRole('region', { name: 'Check the PDF rates' });
  await expect(review.getByLabel('Rate, rate 1', { exact: true })).toHaveValue('20,000', { timeout: 60_000 });
  await expect(review.getByTestId('pdf-agreement').filter({ hasText: 'broken.pdf' })).toContainText('Not read. This file is not a PDF that can be opened');
  await expect(review).toContainText('Page 1: Pune Chakan 32 ft MXL 20,000');

  // what the page does not say is asked for, and nothing is audited until it is answered
  const confirm = review.getByRole('button', { name: 'Confirm 1 rate' });
  const run = p.getByRole('button', { name: 'Run the audit' });
  await expect(confirm).toBeDisabled();
  await expect(run).toBeDisabled();
  await expect(p.getByTestId('prospect-rates-read')).toHaveCount(0);
  await expect(review).toContainText('Enter the currency.');
  await review.getByLabel('Currency, rate 1').fill('INR');
  await expect(review).not.toContainText('Enter the currency.');
  await review.getByLabel('is not allowed: report it as a finding').check();
  await expect(confirm).toBeDisabled();
  await review.getByLabel('What clause 1 means: Toll').selectOption('open');
  await confirm.click();
  await expect(p.getByTestId('prospect-rates-read')).toContainText('konkan-rates.pdf: 2 of 2 rows read');
  await run.click();
  const report = p.getByTestId('prospect-report');
  await expect(report).toContainText('Base freight above the contract rate');
  await expect(report).toContainText('gives no single amount to check it against');
  await expect(p.getByTestId('prospect-headline')).toContainText('₹1,800 recoverable');

  // the same clause read the other way: toll is in the rate, so a toll that is billed is a finding
  await p.getByRole('button', { name: 'See or change the rows' }).click();
  await review.getByLabel('What clause 1 means: Toll').selectOption('included');
  await confirm.click();
  await expect(report).toHaveCount(0);
  await run.click();
  await expect(p.getByTestId('prospect-headline')).toContainText('₹2,700 recoverable');
  expect(sent).toEqual([]);
  expect(app.errors).toEqual([]);
});

test('the sample PDF agreements open for checking and stay marked as sample data', async ({ app }) => {
  const { page: p } = app;
  test.setTimeout(120_000);
  await app.open('audit');
  await p.getByRole('button', { name: 'Prospect audit', exact: true }).click();
  await p.getByRole('button', { name: 'Try sample PDF rates' }).click();
  const review = p.getByRole('region', { name: 'Check the PDF rates' });
  await expect(review.getByTestId('pdf-agreement')).toHaveCount(4, { timeout: 60_000 });
  for (const one of await review.getByLabel('is not allowed: report it as a finding').all()) await one.check();
  await review.getByRole('button', { name: 'Confirm 17 rates' }).click();
  await p.getByRole('button', { name: 'Run the audit' }).click();
  await expect(p.getByTestId('prospect-report')).toContainText('Sample data');
  await expect(p.getByTestId('prospect-headline')).toContainText('recoverable');
  expect(app.errors).toEqual([]);
});

test('a scan is held until a person has counted its rates', async ({ app }) => {
  const { page: p } = app;
  test.setTimeout(180_000);
  await app.open('audit');
  await p.getByRole('button', { name: 'Prospect audit', exact: true }).click();
  await p.getByLabel('Rate cards and contracts file').setInputFiles(pdf('scan.pdf', readFileSync('tests/fixtures/rates/scan-air-card.pdf')));
  const count = p.getByRole('group', { name: 'Count the rates in scan.pdf' });
  await expect(count).toContainText('Enter the number you count.', { timeout: 150_000 });
  await count.getByRole('textbox').fill('40');
  await expect(count).toContainText('You counted 40');
  await expect(p.getByRole('button', { name: /^Confirm \d+ rates?$/ })).toBeDisabled();
  await count.getByLabel('The numbers are meant to differ').check();
  await expect(count).not.toContainText('You counted');
  if (process.env.SHOTS) await count.scrollIntoViewIfNeeded();
  if (process.env.SHOTS) for (const scheme of ['light', 'dark'] as const) for (const w of [1440, 390]) {
    await p.emulateMedia({ colorScheme: scheme });
    await p.setViewportSize({ width: w, height: 1000 });
    await count.scrollIntoViewIfNeeded();
    await p.screenshot({ path: `${process.env.SHOTS}/scan-${scheme}-${w}.png` });
  }
  expect(app.errors).toEqual([]);
});

test('a line an unknown minimum may explain is shown and not claimed', async ({ app }) => {
  const { page: p } = app;
  test.setTimeout(120_000);
  await app.open('audit');
  await p.getByRole('button', { name: 'Prospect audit', exact: true }).click();
  await p.getByLabel('Carrier invoices file').setInputFiles({ name: 'invoices.csv', mimeType: 'text/csv', buffer: Buffer.from(INVOICES) });
  await p.getByLabel('Rate cards and contracts file').setInputFiles({ name: 'rates.csv', mimeType: 'text/csv', buffer: Buffer.from('Carrier,Origin,Destination,Per,Equipment,Rate,Currency,Minimum charge\nKonkan Roadways,Pune,Chakan,trip,32 ft MXL,20000,INR,unknown\n') });
  // the sheet has freight only: until a person says that is all that was agreed, the toll is not claimed
  await p.getByRole('button', { name: 'Run the audit' }).click();
  await expect(p.getByTestId('prospect-headline')).toContainText('₹0 recoverable');
  await p.getByTestId('lists-all').getByRole('button', { name: 'Yes', exact: true }).click();
  await p.getByRole('button', { name: 'Run the audit' }).click();
  await expect(p.getByTestId('prospect-headline')).toContainText('₹900 recoverable');
  const lines = p.getByRole('table', { name: 'Lines a minimum charge may explain' });
  await expect(lines).toContainText('₹21,800');
  await expect(lines).toContainText('₹20,000');
  if (process.env.SHOTS) for (const scheme of ['light', 'dark'] as const) for (const w of [1440, 390]) {
    await p.emulateMedia({ colorScheme: scheme });
    await p.setViewportSize({ width: w, height: 1000 });
    await lines.scrollIntoViewIfNeeded();
    await p.screenshot({ path: `${process.env.SHOTS}/min-${scheme}-${w}.png` });
  }
  expect(app.errors).toEqual([]);
});
