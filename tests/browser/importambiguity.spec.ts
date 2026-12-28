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
  await main.getByLabel('New source name').fill('Made-up source');
  await main.getByRole('button', { name: 'Create source' }).click();
  await expect(main.getByLabel('Source for remembered place aliases')).toHaveValue(/.+/);
  await review.getByLabel('Remember chosen places for future files from Made-up source').check();
  await review.getByLabel(/In “Cargo ready”/).selectOption('dmy');
  await review.getByLabel(/Row 2: “Shanghai Road”/).selectOption('CNSHA');
  await expect(main.getByRole('button', { name: 'Create 1 orders' })).toBeEnabled();
  await main.getByLabel('Spreadsheet file').setInputFiles({ name: 'again.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await main.getByLabel('Source for remembered place aliases').selectOption({ label: 'Made-up source (orders)' });
  await expect(review.getByLabel(/Row 2: “Shanghai Road”/)).toHaveCount(0);
  await review.getByLabel(/In “Cargo ready”/).selectOption('dmy');
  await expect(main.getByRole('button', { name: 'Create 1 orders' })).toBeEnabled();
  expect(app.errors).toEqual([]);
});
