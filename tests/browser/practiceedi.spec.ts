import { test, expect } from './fixtures';

test('sandbox EDI examples record invoices and explain refused samples', async ({ app }) => {
  const { page } = app;
  await app.open();
  await page.getByRole('button', { name: 'Generate 100 simulated shipments' }).click();
  await expect(page.getByRole('button', { name: 'Generate 100 simulated shipments' })).toBeHidden({ timeout: 60_000 });
  await app.open('intake');
  await page.getByRole('button', { name: 'Import a file' }).click();
  const panel = page.getByRole('region', { name: 'Practice EDI examples' });
  await expect(panel.getByLabel('Practice EDI shipment').locator('option').nth(1)).toBeAttached();
  await panel.getByLabel('Practice EDI shipment').selectOption({ index: 1 });
  await panel.getByRole('button', { name: 'Run X12 210 sample' }).click();
  await expect(panel.getByRole('status')).toContainText('added to Freight audit');
  await panel.getByRole('button', { name: 'Try a refused sample' }).click();
  await expect(panel.getByRole('status')).toContainText('Sample refused');
  await expect(panel.getByRole('list')).toContainText('simulated-invoice-210.edi');
  await page.reload();
  await app.open('intake');
  await page.getByRole('button', { name: 'Import a file' }).click();
  await expect(page.getByRole('region', { name: 'Practice EDI examples' }).getByRole('list')).toContainText('simulated-invoice-210.edi');
  expect(app.errors).toEqual([]);
});
