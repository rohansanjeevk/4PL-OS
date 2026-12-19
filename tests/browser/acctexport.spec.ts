// Accounting export (#386): Tally vouchers, a journal and a bank upload file from approved documents, each
// marked simulated in the sandbox and recorded as a download.
import { readFileSync } from 'node:fs';
import { test, expect, loadDemo } from './fixtures';

test('approved documents export to Tally, a journal and a bank file, marked simulated', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await app.open('audit');
  const main = page.locator('main');
  // carrier invoices approved and paid in a run
  await main.getByRole('button', { name: /^Rate cards/ }).click();
  await main.getByRole('button', { name: 'Publish rate cards from current market quotes' }).click();
  await main.getByRole('button', { name: /^Invoices/ }).click();
  await main.getByRole('button', { name: 'Simulate carrier invoices' }).click();
  const approve = main.getByRole('button', { name: /^Approve \d+ clean$/ });
  await expect(approve).toBeEnabled({ timeout: 30_000 });
  await approve.click();
  await main.getByRole('button', { name: 'Payables & cash' }).click();
  await main.getByLabel('Days ahead').fill('90');
  await main.getByRole('button', { name: 'Draft a payment run' }).click();
  const run = main.getByTestId('pay-run').first();
  await run.getByRole('button', { name: 'Approve the run' }).click();
  await expect(run).toContainText('Approved by');
  // a client invoice approved
  await main.getByRole('button', { name: /^Client billing/ }).click();
  await main.getByRole('button', { name: 'Use sample client rates' }).click();
  await main.getByRole('button', { name: /^Draft invoice \(\d+\)$/ }).first().click();
  await main.getByRole('button', { name: 'Approve', exact: true }).first().click();
  await expect(main.getByText(/^Approved by/).first()).toBeVisible();

  await main.getByRole('button', { name: 'Accounting export' }).click();
  await expect(main.getByTestId('acct-sim')).toBeVisible();
  await main.getByLabel('From').fill('2020-01-01');
  await main.getByLabel('To').fill(new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10));
  const summary = main.getByTestId('acct-summary');
  await expect(summary).toContainText(/[1-9]\d* sales/);
  await expect(summary).toContainText(/[1-9]\d* purchase/);
  await expect(summary).toContainText(/[1-9]\d* payment/);
  await expect(summary).toContainText('every voucher balances');

  const [tally] = await Promise.all([page.waitForEvent('download'), main.getByRole('button', { name: 'Download Tally XML' }).click()]);
  expect(tally.suggestedFilename()).toMatch(/^tally-vouchers-\d{8}-\d{8}-SIMULATED\.xml$/);
  const xml = readFileSync(await tally.path(), 'utf8');
  expect(xml).toContain('Data: SIMULATED');
  expect(xml).toContain('<VOUCHERTYPENAME>Sales</VOUCHERTYPENAME>');
  expect(xml).toContain('<VOUCHERTYPENAME>Payment</VOUCHERTYPENAME>');
  const sum = [...xml.matchAll(/<AMOUNT>(-?[\d.]+)<\/AMOUNT>/g)].reduce((a, m) => a + Number(m[1]), 0);
  expect(Math.abs(sum)).toBeLessThan(0.01);

  const [journal] = await Promise.all([page.waitForEvent('download'), main.getByRole('button', { name: 'Download journal CSV' }).click()]);
  const csv = readFileSync(await journal.path(), 'utf8');
  expect(csv.split('\n')[0]).toContain('Data: SIMULATED');
  expect(csv.split('\n')[1]).toBe('Date,Voucher type,Voucher,Ledger,Debit,Credit,GST head,GST rate %,SAC,Reference,Narration,Data');

  await expect(main.getByTestId('bank-summary')).toContainText(/[1-9]\d* payees?/);
  await expect(main.getByTestId('bank-summary')).toContainText('No bank details recorded');
  await main.getByLabel('Heading 1', { exact: true }).fill('Txn Type');
  const [bank] = await Promise.all([page.waitForEvent('download'), main.getByRole('button', { name: 'Download bank file' }).click()]);
  const rows = readFileSync(await bank.path(), 'utf8').split('\n');
  expect(rows[0]).toMatch(/^# SIMULATED payment run/);
  expect(rows[1]).toMatch(/^Txn Type,Beneficiary Name,/);

  await expect(main.getByRole('list', { name: 'Downloads recorded' }).locator('li')).toHaveCount(3);
  await expect(main.getByRole('list', { name: 'Downloads recorded' })).toContainText('simulated');
  // ledger names: an admin can rename one, and the next export uses it
  await main.getByRole('button', { name: 'Show' }).click();
  await main.getByLabel('Bank account', { exact: true }).fill('HDFC Current A/c');
  await main.getByRole('button', { name: 'Save ledger names' }).click();
  await expect(main.getByText('Saved.')).toBeVisible();
  await expect(main.getByRole('table', { name: 'Vouchers' })).toContainText('HDFC Current A/c Cr');
  expect(app.errors).toEqual([]);
});
