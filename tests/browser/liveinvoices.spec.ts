// Audit in Live with nothing set up (#1547): a carrier invoice can be entered before any rate card, and the ways to add rates work.
import { test, expect } from './fixtures';

test('a new company enters an invoice, then finds how to add its rates', async ({ app }) => {
  const { page } = app;
  await app.open();
  await page.getByRole('button', { name: 'Live', exact: true }).click();
  await page.evaluate(() => (location.hash = 'audit'));
  const main = page.locator('main');
  await expect(main.getByRole('note').filter({ hasText: 'No rate cards yet' })).toContainText('checked against the rate a person agreed or typed');
  await expect(main.getByRole('button', { name: /Simulate|Publish rate cards/ })).toHaveCount(0);
  await main.getByRole('button', { name: 'Enter invoice' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Invoice number').fill('VRL/7781');
  await form.locator('tbody tr td:nth-child(3) input').fill('LR-1');
  await form.getByLabel('Line 1 amount').fill('52000.75');
  await form.getByRole('button', { name: 'Add to audit' }).click();
  await expect(form).toHaveCount(0);
  await expect(main.getByRole('listitem').filter({ hasText: 'VRL/7781' })).toContainText('Review');

  await main.getByRole('button', { name: 'Add rate cards' }).click();
  await expect(main.getByRole('button', { name: 'Read a contract' })).toBeEnabled();
  await main.getByRole('button', { name: 'Bring in a rate sheet' }).click();
  await expect(page).toHaveURL(/#intake$/);
  await expect(main.getByText('Drop a file here, or choose one').first()).toBeVisible();
  expect(app.errors).toEqual([]);
});
