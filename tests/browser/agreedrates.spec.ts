// Loads go to the carriers with an agreed rate, at that rate (#1499): a carrier and a rate added by the team show on the
// load, a client nobody has a rate for gets a question in place of a price, and a typed rate sends the tender.
import { test, expect } from './fixtures';

const D = 864e5;
test('a load is offered at the agreed rate, and with none the screen asks', async ({ app }) => {
  const { page } = app;
  const now = Date.now();
  let n = 0;
  const E = (x: object, id = '_ag') => ({ id: `ag${++n}`, aggregateId: id, shipmentId: id, occurredAt: now - 2 * D + n, recordedAt: now - 2 * D + n, source: 'manual', actor: 'ana', ...x });
  const truck = '32 ft MXL (15 t)';
  const order = (id: string, clientId: string) =>
    E({ type: 'ORDER_CREATED', order: { id, ref: `PO-${id}`, clientId, origin: 'BHW', destination: 'GGN', readyAt: now + D, requiredAt: now + 6 * D, incoterm: 'DAP', lines: [{ sku: 'BOX', description: 'Cartons', qty: 10, weightKg: 8000, volumeCbm: 30 }], weightKg: 8000, volumeCbm: 30 } }, id);
  const load = (id: string, clientId: string, orderId: string) =>
    E({ type: 'LOAD_PLANNED', load: { id, ref: `LD-${id}`, clientId, orderIds: [orderId], laneId: 'T-BHW-GGN', equipment: { mode: 'road', type: truck, count: 1, utilVol: 0.5, utilWt: 0.5, label: `1 × ${truck}` }, startAt: now + D, simulated: false, autopilot: false } }, id);
  const events = [
    E({ type: 'REF_CLIENT_SET', client: { id: 'ORION', name: 'Orion Foods', short: 'Orion', tier: 'standard' } }),
    E({ type: 'REF_CLIENT_SET', client: { id: 'ZENITH', name: 'Zenith Tools', short: 'Zenith', tier: 'standard' } }),
    E({ type: 'REF_PARTY_SET', party: { id: 'SAFER', name: 'Safe Roads', kind: 'road', code: 'SAFER', feed: 'Email status' } }),
    E({ type: 'REF_LANE_SET', lane: { id: 'T-BHW-GGN', label: 'Bhiwandi to Gurugram by road', legs: [{ mode: 'road', from: 'BHW', to: 'GGN', transitH: 48 }], clients: ['ORION', 'ZENITH'] } }),
    E({ type: 'RATECARD_PUBLISHED', card: { id: 'rc:SAFER:BHW:GGN', version: 1, partyId: 'SAFER', from: 'BHW', to: 'GGN', mode: 'road', ccy: 'INR', basis: 'trip', base: { [truck]: 41250 }, charges: [], clientId: 'ORION', validFrom: now - 90 * D, validTo: now + 200 * D } }),
    order('OR1', 'ORION'), order('ZE1', 'ZENITH'), load('ORI', 'ORION', 'OR1'), load('ZEN', 'ZENITH', 'ZE1'),
  ];
  await page.addInitScript(([key, v]) => {
    localStorage.setItem('fourpl.autoSim', '0');
    if (!localStorage.getItem(key)) localStorage.setItem(key, v);
  }, ['fourpl-os-local-v1', JSON.stringify({ 'events/agreed': { kind: 'batch', source: 'manual', label: 'Practice loads', events } })] as const);

  await app.open('orders');
  const main = page.locator('main');
  await main.getByRole('button', { name: /^Loads & tenders/ }).click();

  await main.getByRole('button', { name: /LD-ORI/ }).click();
  const row = main.locator('#carrier-row-ORI-1-SAFER');
  await expect(row).toContainText('Safe Roads');
  await expect(row).toContainText('41,250');
  await expect(row).toContainText('Rate card v1');
  await expect(main.locator('[id^="carrier-row-ORI-1-"]')).toHaveCount(1);
  await expect(main).toContainText('other carriers have no agreed rate for this leg');

  await main.getByRole('button', { name: /LD-ZEN/ }).click();
  await expect(main).toContainText('No carrier has an agreed rate for this leg, so no price is filled in');
  await expect(main.locator('[id^="carrier-row-ZEN-1-"]')).toHaveCount(0);
  const ask = main.getByRole('list', { name: 'No agreed rate for leg 1' });
  const safe = ask.getByRole('listitem').filter({ hasText: 'Safe Roads' });
  await expect(safe).toContainText('agreed for Orion Foods');
  await expect(safe.getByRole('button', { name: 'Send tender' })).toBeDisabled();
  await safe.getByLabel('Rate from Safe Roads').fill('43500');
  await safe.getByRole('button', { name: 'Send tender' }).click();
  const asked = main.getByRole('list', { name: 'Asked at another price for leg 1' });
  await expect(asked).toContainText('Safe Roads at ₹43,500');
  await expect(asked).toContainText('Sent');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/agreedrates.png` });
  expect(app.errors).toEqual([]);
});

test('the one plan uses the agreed rate, asks that carrier at it, and names the orders nobody has a rate for (#1514)', async ({ app }) => {
  const { page } = app;
  test.setTimeout(120_000);
  const now = Date.now();
  let n = 0;
  const E = (x: object, id = '_ap') => ({ id: `ap${++n}`, aggregateId: id, shipmentId: id, occurredAt: now - 2 * D + n, recordedAt: now - 2 * D + n, source: 'manual', actor: 'ana', ...x });
  const truck = '32 ft MXL (15 t)';
  const order = (id: string, clientId: string) =>
    E({ type: 'ORDER_CREATED', order: { id, ref: `PO-${id}`, clientId, origin: 'BHW', destination: 'GGN', readyAt: now + D, requiredAt: now + 7 * D, incoterm: 'DAP', lines: [{ sku: 'BOX', description: 'Cartons', qty: 10, weightKg: 6000, volumeCbm: 25 }], weightKg: 6000, volumeCbm: 25 } }, id);
  const events = [
    E({ type: 'REF_CLIENT_SET', client: { id: 'ORION', name: 'Orion Foods', short: 'Orion', tier: 'standard' } }),
    E({ type: 'REF_CLIENT_SET', client: { id: 'ZENITH', name: 'Zenith Tools', short: 'Zenith', tier: 'standard' } }),
    E({ type: 'REF_PARTY_SET', party: { id: 'SAFER', name: 'Safe Roads', kind: 'road', code: 'SAFER', feed: 'Email status' } }),
    E({ type: 'REF_LANE_SET', lane: { id: 'T-BHW-GGN', label: 'Bhiwandi to Gurugram by road', legs: [{ mode: 'road', from: 'BHW', to: 'GGN', transitH: 48 }], clients: ['ORION', 'ZENITH'] } }),
    E({ type: 'RATECARD_PUBLISHED', card: { id: 'rc:SAFER:BHW:GGN', version: 1, partyId: 'SAFER', from: 'BHW', to: 'GGN', mode: 'road', ccy: 'INR', basis: 'trip', base: { [truck]: 41250 }, charges: [], clientId: 'ORION', validFrom: now - 90 * D, validTo: now + 200 * D } }),
    order('OR1', 'ORION'), order('OR2', 'ORION'), order('ZE1', 'ZENITH'), order('ZE2', 'ZENITH'),
  ];
  await page.addInitScript(([key, v]) => {
    localStorage.setItem('fourpl.autoSim', '0');
    if (!localStorage.getItem(key)) localStorage.setItem(key, v);
  }, ['fourpl-os-local-v1', JSON.stringify({ 'events/agreedplan': { kind: 'batch', source: 'manual', label: 'Practice orders', events } })] as const);

  await app.open('orders');
  const main = page.locator('main');
  // the group finder: the shared truck's price where it is agreed, no saving where a truck alone has no rate, and trucks only with none at all
  const groups = main.getByRole('region', { name: 'Could travel together' });
  await expect(groups).toContainText('₹41,250 as one load at the agreed rate');
  await expect(groups).not.toContainText('saves ₹');
  await expect(groups).toContainText('saves 1 truck');
  await expect(groups).toContainText('No carrier has an agreed rate for the shared load, so no cost is shown');

  await main.getByRole('button', { name: 'One plan', exact: true }).click();
  const view = main.getByTestId('one-plan');
  await view.getByRole('button', { name: 'Work out one plan' }).click();
  const none = view.getByTestId('plan-no-rate');
  await expect(none).toContainText('2 orders are not in the plan, because no carrier has an agreed rate for them', { timeout: 60_000 });
  await expect(none).toContainText('Zenith');
  await expect(none).toContainText('PO-ZE1, PO-ZE2');
  await expect(view.getByTestId('plan-load')).toHaveCount(1);
  const card = view.getByTestId('plan-load');
  await expect(card).toContainText('Orion');
  await expect(card).toContainText('₹41,250');
  await expect(card).toContainText('Safe Roads');
  await expect(card).toContainText('at agreed rates');
  // the orders left out are named, not taken for new ones
  await expect(view).not.toContainText('Orders have changed');
  await card.getByRole('button', { name: 'Approve and ask carriers' }).click();
  const made = card.getByRole('button', { name: /^Approved as LD-/ });
  await expect(made).toBeVisible({ timeout: 30_000 });
  await made.click();
  await expect(main.locator('[id^="carrier-row-"][id$="-SAFER"]')).toContainText('41,250');
  await expect(main.locator('[id^="carrier-row-"][id$="-SAFER"]')).toContainText(/Sent|Accepted|Rejected/);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/agreedplan.png` });
  expect(app.errors).toEqual([]);
});
