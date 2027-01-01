// Warehouse for customers (#516): in the sandbox, the practice warehouse receives against a notice, puts a pallet
// away, drafts storage bills, and a customer's view holds only its own stock.
import { test, expect, loadDemo } from './fixtures';

test('warehouse for customers: receive, put away, bill, and each customer sees only its own', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('network');
  await page.getByRole('button', { name: 'Warehouse for customers', exact: true }).or(page.getByRole('tab', { name: 'Warehouse for customers' })).first().click();
  const view = page.getByLabel('Warehouse for customers');
  await view.getByRole('button', { name: 'Load the practice warehouse' }).click();
  await expect(view).toContainText('Practice warehouse: made-up customers', { timeout: 30_000 });
  await expect(page.getByTestId('wms-customer')).toHaveCount(2, { timeout: 30_000 });
  await expect(view).toContainText('expected 3 pallets, received 2');
  await expect(view).toContainText('Practice: LAMP-200 expected 120 units, received 80');
  // receive a notice still expected, then put one dock pallet away
  const expected = page.getByTestId('wms-asn').filter({ has: page.getByRole('button', { name: 'Receive as notified' }) }).first();
  const ref = (await expected.locator('td').first().innerText()).trim();
  await expected.getByRole('button', { name: 'Receive as notified' }).click();
  await expect(page.getByTestId('wms-asn').filter({ hasText: ref })).toContainText('received, at the dock');
  const docks = page.getByTestId('wms-dock');
  const before = await docks.count();
  await docks.first().getByRole('button', { name: /^Put one away to A\d{2}-\d{2}-\d$/ }).click();
  await expect(view).toContainText(/pallets stored/);
  expect(before).toBeGreaterThan(0);
  await expect(page.getByTestId('wms-bill-total').first()).toContainText('₹');
  // outbound: the practice warehouse opens with one dispatch done and one pick list open; pick it oldest-first
  // and dispatch it against its practice shipment
  await expect(view).toContainText('PRACTICE-SHP-LUMEN-1');
  const openPick = page.getByTestId('wms-pick').filter({ hasText: 'PRACTICE-ORDER-KIRAN-1' });
  await openPick.getByRole('button', { name: /^Pick RICE-25KG from A\d{2}-\d{2}-\d \(oldest first\)$/ }).click();
  await openPick.getByRole('button', { name: /^Pick RICE-25KG from A\d{2}-\d{2}-\d \(oldest first\)$/ }).click();
  await openPick.getByRole('button', { name: 'Dispatch against practice shipment' }).click();
  await expect(openPick).toContainText('dispatched against PRACTICE-SHP-KIRAN-1', { timeout: 30_000 });
  // docks and yard: practice slots, a carrier-link booking and the yard's own trucks
  await expect(view).toContainText('Docks and yard (practice)');
  await expect(page.getByTestId('wms-yard')).toContainText('yard spots');
  await expect(page.getByTestId('wms-slot').filter({ hasText: 'carrier link (practice)' }).first()).toContainText('receiving');
  await expect(view).toContainText('Practice carrier link');
  await expect(view).toContainText('/dock.html#t=');
  // value-added tasks: the practice customer opens with kitting and labelling on its bill
  await expect(view).toContainText('Value-added tasks');
  await expect(page.getByTestId('wms-task').filter({ hasText: 'kitting' })).toHaveCount(2);
  await expect(view).toContainText('Kitting');
  await expect(view).toContainText('Labelling');
  // billing: the monthly bill to the cut-off day, per-item rates and a minimum, approved into a draft invoice
  await expect(view).toContainText('Stock and monthly bills');
  await expect(view).toContainText('Minimum monthly charge top-up');
  await expect(view).toContainText('Storage RICE-25KG');
  const lumen = page.getByTestId('wms-customer').filter({ hasText: 'Lumen Home (practice)' });
  await lumen.getByRole('button', { name: 'Approve monthly bill and draft client invoice' }).click();
  await expect(lumen.getByTestId('wms-invoice-draft')).toContainText('SAC 996729', { timeout: 30_000 });
  await expect(lumen.getByTestId('wms-invoice-draft')).toContainText('never sent');
  // cycle count: count an item one pallet short, adjust with a reason, stock follows
  await expect(view).toContainText('Cycle counts and stock adjustments');
  await view.getByLabel('Item to count').selectOption({ label: 'Kiran Foods (practice): RICE-25KG' });
  await view.getByLabel('Counted pallets').fill('3');
  await view.getByLabel('Counted units').fill('120');
  await view.getByRole('button', { name: 'Record count' }).click();
  const countRow = page.getByTestId('wms-count').filter({ hasText: 'RICE-25KG' }).first();
  await expect(countRow).toContainText('counted 3 pallets', { timeout: 30_000 });
  await countRow.getByRole('button', { name: /Record adjustment/ }).click();
  await expect(countRow).toContainText('adjustment lost, approved', { timeout: 30_000 });
  // The sandbox warehouse can answer a practice customer's request with the existing pick flow.
  const request = view.getByTestId('wms-request').filter({ hasText: 'PRACTICE-REQUEST-KIRAN' });
  await expect(request).toContainText('Practice:');
  await request.getByRole('button', { name: 'Make the pick list' }).click();
  await expect(request).toHaveCount(0);
  await expect(view.getByTestId('wms-pick').filter({ hasText: 'PRACTICE-REQUEST-KIRAN' })).toContainText('to pick');
  // a customer's own view
  await view.getByRole('button', { name: 'Lumen Home (practice)', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Practice receipt unit differences' })).toContainText('LAMP-200 expected 120 units, received 80');
  await view.getByRole('button', { name: 'Kiran Foods (practice)', exact: true }).click();
  const cv = page.getByTestId('wms-customer-view');
  await expect(cv).toContainText('RICE-25KG');
  const requests = cv.getByTestId('wms-practice-requests');
  await expect(requests).toContainText('PRACTICE-REQUEST-KIRAN');
  await expect(requests).toContainText('open');
  await expect(requests).not.toContainText('PRACTICE-REQUEST-LUMEN');
  await expect(cv).not.toContainText('Lumen');
  await expect(cv).not.toContainText('LAMP-200');
  const age = cv.getByTestId('wms-stock-age');
  await expect(age).toContainText('Stock age in locations (simulated)');
  await expect(age).toContainText('RICE-25KG');
  await expect(age).not.toContainText('LAMP-200');
  await expect(age).toContainText('not expiry or shelf life');
  await expect(age).toContainText('Date unknown');
  await expect(cv).toContainText('dispatch slot for PRACTICE-ORDER-KIRAN-1');
  await expect(cv).toContainText('Stock adjustment');
  expect(app.errors).toEqual([]);
});
