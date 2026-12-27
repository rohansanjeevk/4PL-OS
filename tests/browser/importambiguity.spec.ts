import { test, expect } from './fixtures';

test('a person chooses an ambiguous place and date before importing', async ({ app }) => {
  await app.open();
  await app.page.evaluate(() => (location.hash = 'intake'));
  const main = app.page.locator('main');
  await main.getByRole('button', { name: 'Orders, rates and scorecards' }).click();
  const csv = 'PO number,Customer,Ship from,Ship to,Cargo ready,Due date,Gross weight kg,CBM\nSIM-ORDER-1,Kestrel,Shanghai Road,BHW,05/06/2027,30/06/2027,100,1\n';
  await main.getByLabel('Spreadsheet file').setInputFiles({ name: 'made-up-orders.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  const review = main.getByRole('region', { name: 'Confirm dates and places' });
  await expect(review).toBeVisible();
  await expect(main.getByRole('button', { name: /^Create \d+ orders$/ })).toBeDisabled();
  await review.getByLabel(/In “Cargo ready”/).selectOption('dmy');
  await review.getByLabel(/Row 2: “Shanghai Road”/).selectOption('CNSHA');
  await expect(main.getByRole('button', { name: 'Create 1 orders' })).toBeEnabled();
  expect(app.errors).toEqual([]);
});
