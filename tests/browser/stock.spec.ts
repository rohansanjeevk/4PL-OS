// Stock at risk (ported from smoke23.py): the tower panel by client and site, order lines under a site,
// the twin check, and the count received on a delivered shipment, recorded in its event log.
import { test, expect, loadDemo } from './fixtures';

test('stock at risk and a count received', async ({ app }) => {
  const { page } = app;
  await loadDemo(app);
  const main = page.locator('main');
  await page.evaluate(() => (location.hash = 'tower'));
  const panel = main.locator('section[aria-label="Stock at risk"]');
  await expect(panel).toContainText(/order lines? .*(after the site needs|need-by)|No order line is due/);
  const rows = panel.locator('tbody tr');
  await rows.first().click();
  await expect(panel.locator('td[colspan]').first()).toBeVisible();
  await panel.getByRole('button', { name: 'Check against the twin' }).click();
  await expect(panel).toContainText('Arrivals from the twin', { timeout: 30_000 });

  await page.evaluate(() => (location.hash = 'shipments'));
  await main.getByLabel('Status').selectOption('Delivered');
  await main.locator('tbody tr').first().click();
  const aside = page.locator('aside');
  const record = aside.getByRole('button', { name: /^(Record|Correct) the count received$/ });
  await record.click();
  // the field, not the journey's "Received at origin" step above it (#1075)
  const first = aside.getByRole('textbox', { name: /^Received / }).first();
  await first.fill('0');
  await aside.getByLabel('Note').fill('Five cartons damaged');
  await aside.getByRole('button', { name: 'Save the count' }).click();
  await expect(aside.getByRole('button', { name: 'Correct the count received' })).toBeVisible();
  await aside.getByRole('button', { name: /^Event log/ }).click();
  await expect(aside).toContainText(/count|received/i);
  expect(app.errors).toEqual([]);
});
