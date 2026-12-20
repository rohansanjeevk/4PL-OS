// Tax by country (#559): practice markets give a German client VAT and a US client freight not taxed, with the
// wording on the invoice, and the German entity's books export to QuickBooks, Xero and SAP layouts that balance,
// marked simulated.
import { readFileSync } from 'node:fs';
import { test, expect, loadDemo } from './fixtures';

test('a German and a US practice client get their tax lines, and the books export balanced', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('audit');
  const main = page.locator('main');
  await main.getByRole('button', { name: /^Client billing/ }).click();
  await main.getByRole('button', { name: 'Use sample client rates' }).click();
  const tax = main.getByRole('region', { name: 'Tax by country' });
  await tax.getByRole('button', { name: 'Add practice markets' }).click();
  await expect(main.getByTestId('tax-msg')).toContainText('Practice markets added');
  await expect(tax.getByRole('table', { name: 'Billing entities' })).toContainText('Practice Logistics GmbH');
  await expect(tax.getByRole('table', { name: 'Tax rates' })).toContainText('Sample for practice, not current law');

  const invoices = main.locator('section').filter({ has: page.getByRole('heading', { name: 'Client invoices' }) });
  const hanse = invoices.getByRole('row').filter({ hasText: 'Hanse' });
  await expect(hanse).toContainText('VAT, mixed');
  await hanse.getByRole('button').first().click();
  await expect(main.getByTestId('tax-note')).toContainText('Articles 146 and 153');
  await expect(main.getByTestId('tax-note')).toContainText('sample rate for practice');
  await hanse.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(hanse).toContainText('Approved by');

  const lake = invoices.getByRole('row').filter({ hasText: 'Lakeside' });
  await expect(lake).toContainText('Sales tax: not taxed');
  await lake.getByRole('button').first().click();
  await expect(main.getByTestId('tax-note')).toContainText('not subject to sales tax in most states');
  await lake.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(lake).toContainText('Approved by');

  await main.getByRole('button', { name: 'Accounting export' }).click();
  await main.getByLabel('From').fill('2020-01-01');
  await main.getByLabel('To').fill(new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10));
  await main.getByLabel('Entity', { exact: true }).selectOption({ label: 'Practice Logistics GmbH' });
  await expect(main.getByTestId('acct-summary')).toContainText('1 voucher: 1 sales');
  await expect(main.getByRole('table', { name: 'Vouchers' })).toContainText('Output VAT Cr');
  await expect(main.getByTestId('layout-summary')).toContainText('balanced');

  const [qbo] = await Promise.all([page.waitForEvent('download'), main.getByRole('button', { name: 'Download QuickBooks file' }).click()]);
  expect(qbo.suggestedFilename()).toMatch(/^quickbooks-journal-\d{8}-\d{8}-SIMULATED\.csv$/);
  const q = readFileSync(await qbo.path(), 'utf8').trim().split('\n');
  expect(q[0]).toMatch(/^# SIMULATED/);
  expect(q[1]).toBe('Journal No,Journal Date,Account Name,Debits,Credits,Description,Name,Currency Code');

  await main.getByLabel('Journal layout', { exact: true }).selectOption({ label: 'Xero: manual journals' });
  const [xero] = await Promise.all([page.waitForEvent('download'), main.getByRole('button', { name: 'Download Xero file' }).click()]);
  const x = readFileSync(await xero.path(), 'utf8').trim().split('\n').slice(2);
  const total = x.reduce((a, r) => a + Number(r.split(',').at(-1)), 0);
  expect(x.length).toBeGreaterThan(2);
  expect(Math.abs(total)).toBeLessThan(0.01);

  await main.getByLabel('Entity', { exact: true }).selectOption({ label: 'Practice Logistics Inc' });
  await main.getByLabel('Journal layout', { exact: true }).selectOption({ label: 'SAP: generic journal upload' });
  await expect(main.getByTestId('layout-summary')).toContainText('balanced');
  await main.getByRole('button', { name: 'Download SAP file' }).click();
  await expect(main.getByRole('list', { name: 'Downloads recorded' }).locator('li')).toHaveCount(3);
  expect(app.errors).toEqual([]);
});
