// The payment export in Audit (#1594): the INR column has the paise of what was approved.
import { test, expect } from './fixtures';

test('an invoice with paise is exported at the amount approved', async ({ app }) => {
  const { page } = app;
  await app.open();
  await page.getByRole('button', { name: 'Live', exact: true }).click();
  await page.evaluate(() => (location.hash = 'audit'));
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Enter invoice' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Invoice number').fill('VRL/7781');
  await form.getByLabel(/^Line 1 container/).fill('LR-1');
  await form.getByLabel('Line 1 amount').fill('43500.55');
  await form.getByRole('button', { name: 'Add to audit' }).click();
  await main.getByRole('listitem').getByRole('button').filter({ hasText: 'VRL/7781' }).click();
  await main.getByRole('button', { name: 'Approve in full anyway' }).click();
  await main.getByRole('button', { name: 'Export 1 approved' }).click();
  await expect(page.getByRole('dialog').getByLabel('Export CSV')).toHaveValue(/,VRL\/7781,[\d-]+,INR,43500\.55,43500\.55,43500\.55,/);
  expect(app.errors).toEqual([]);
});
