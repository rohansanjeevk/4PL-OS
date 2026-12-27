// Merged duplicates on the screens that price and pack (#744): with a carrier and an item merged through an approval,
// Items lists the item once and answers a search by the old SKU, Rate cards holds one card for the lane, and typing the
// merged SKU again is refused with the item to change.
import { test, expect } from './fixtures';

const D = 864e5;
test('a merged item and a merged carrier’s rate card are listed once, under the record that stayed', async ({ app }) => {
  const { page } = app;
  const now = Date.now();
  let n = 0;
  const E = (x: object, at: number, actor = 'ana') => ({ id: `mr${++n}`, aggregateId: '_mr', shipmentId: '_mr', occurredAt: at, recordedAt: at, source: 'manual', actor, ...x });
  const merge = (id: string, p: object) => [
    E({ type: 'MASTER_CHANGE_PROPOSED', proposal: { id, kind: 'merge', reason: 'Entered twice', simulated: true, ...p } }, now - 3 * D, 'ana'),
    E({ type: 'MASTER_CHANGE_DECIDED', proposalId: id, decision: 'approved' }, now - 2 * D, 'ben'),
  ];
  const card = (partyId: string, base: number) => E({ type: 'RATECARD_PUBLISHED', card: { id: `rc:${partyId}:GGN:BHW`, version: 1, partyId, from: 'GGN', to: 'BHW', mode: 'road', ccy: 'INR', basis: 'trip', base: { '*': base }, charges: [], validFrom: now - 90 * D, validTo: now + 90 * D, source: 'Practice card' } }, now - 30 * D);
  const item = (sku: string, l: number) => E({ type: 'PRODUCT_SET', product: { sku, description: 'Practice fridge', pack: 'carton', l, w: 0.7, h: 1.8, grossKg: 60 } }, now - 30 * D);
  const events = [
    E({ type: 'REF_PARTY_SET', party: { id: 'TCI-DUP', name: 'TCI Freight Pvt Ltd', kind: 'road', code: 'TCI', feed: 'Email' } }, now - 40 * D),
    card('TCI', 41234), card('TCI-DUP', 39876), item('PF-340', 0.6), item('PF340', 0.9),
    ...merge('mg-c', { domain: 'parties', recordKind: 'carrier', recordId: 'TCI-DUP', canonicalId: 'TCI' }),
    ...merge('mg-i', { domain: 'items', recordId: 'PF340', canonicalId: 'PF-340' }),
  ];
  await page.addInitScript(([key, v]) => {
    localStorage.setItem('fourpl.autoSim', '0');
    if (!localStorage.getItem(key)) localStorage.setItem(key, v);
  }, ['fourpl-os-local-v1', JSON.stringify({ 'events/merged': { kind: 'batch', source: 'manual', label: 'Practice merges', events } })] as const);

  await app.open('network');
  const main = page.locator('main');
  await main.getByRole('button', { name: /^Master data/ }).click();
  await main.getByRole('button', { name: 'Items', exact: true }).click();
  const pm = main.getByTestId('product-master');
  await pm.getByLabel('Find an item').fill('PF340');
  const rows = pm.getByRole('table', { name: 'Items' }).locator('tbody tr');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('PF-340');
  await expect(rows.first()).toContainText('also PF340, merged');
  await expect(rows.first()).toContainText('0.6 × 0.7 × 1.8 m');
  await pm.getByRole('form', { name: 'Item' }).getByLabel('SKU').fill('PF340');
  await expect(pm.getByRole('form', { name: 'Item' })).toContainText('PF340 was merged into PF-340');

  await app.open('audit');
  await main.getByRole('button', { name: /^Rate cards/ }).click();
  await main.getByLabel('Filter rate cards').fill('TCI');
  const kept = main.locator('tbody tr', { hasText: 'holds a merged duplicate’s card' });
  await expect(kept).toHaveCount(1);
  await expect(kept).toContainText('41,234');
  await expect(main).not.toContainText('39,876');
  expect(app.errors).toEqual([]);
});
