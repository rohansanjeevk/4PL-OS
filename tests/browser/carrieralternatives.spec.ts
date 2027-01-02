import { test, expect } from './fixtures';

const H = 3_600_000;
test('recorded rate-card leads respect client scope without promising capacity', async ({ app }) => {
  const { page } = app;
  const now = Date.now();
  let n = 0;
  const event = (body: object, id: string, actor = 'sim') => ({ id: `ca${++n}`, aggregateId: id, shipmentId: id, occurredAt: now - 24 * H + n, recordedAt: now - 24 * H + n, source: 'sim', actor, ...body });
  const leg = { seq: 1, mode: 'road', partyId: 'TCI', from: 'GGN', to: 'BHW', details: {}, milestones: [
    { code: 'PICKED_UP', plannedAt: now - 2 * H, locationId: 'GGN' },
    { code: 'DELIVERED', plannedAt: now + 24 * H, locationId: 'BHW' },
  ] };
  const card = (partyId: string, clientId?: string) => event({ type: 'RATECARD_PUBLISHED', card: { id: `rc:${partyId}:GGN:BHW`, version: 1, partyId, from: 'GGN', to: 'BHW', mode: 'road', ccy: 'INR', basis: 'trip', base: { '*': 12345 }, charges: [], validFrom: now - 48 * H, validTo: now + 48 * H, source: 'sample data: made-up rates for practice, not a real contract', ...(clientId ? { clientId } : {}) } }, `rc:${partyId}:GGN:BHW`, 'system');
  const events = [
    event({ type: 'SHIPMENT_CREATED', plan: { ref: 'EXPOSURE-EXAMPLE', clientId: 'KES', origin: 'GGN', destination: 'BHW', incoterm: 'DAP', refs: {}, weightKg: 1000, pieces: 1, legs: [leg] } }, 'exposure-example'),
    event({ type: 'MILESTONE', classifier: 'ACT', code: 'PICKED_UP', legSeq: 1, at: now - H, locationId: 'GGN' }, 'exposure-example'),
    card('VRL'), card('PRIVATE-KES', 'KES'), card('PRIVATE-AUR', 'AUR'),
  ];
  await page.addInitScript(([key, value]) => {
    localStorage.setItem('fourpl.autoSim', '0');
    if (!localStorage.getItem(key)) localStorage.setItem(key, value);
  }, ['fourpl-os-local-v1', JSON.stringify({ 'events/carrier-alternatives': { kind: 'batch', source: 'sim', label: 'Practice carrier alternatives', events } })] as const);
  await app.open('analytics');
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Carriers', exact: true }).click();
  const exposure = page.getByTestId('carrier-lane-exposure');
  await expect(exposure).toContainText('Current carrier exposure by lane (simulated)');
  const row = exposure.getByRole('table', { name: 'Active legs by lane and carrier' }).locator('tbody tr').filter({ hasText: 'One recorded carrier' }).first();
  const leads = row.getByTestId('carrier-lane-alternatives');
  await leads.getByText('Other carriers with recorded rate cards (practice)').click();
  await expect(leads).toContainText('Only cards available to all clients are shown');
  await expect(leads).toContainText('VRL Logistics · simulated sample rate');
  await expect(leads).not.toContainText('PRIVATE-KES');
  await expect(leads).not.toContainText('PRIVATE-AUR');
  await expect(leads).toContainText('does not establish equipment fit, capacity or willingness');
  await expect(leads).toContainText('nothing is booked');
  await expect(leads).not.toContainText('₹');
  await main.getByLabel('Client', { exact: true }).selectOption('KES');
  if (!(await leads.evaluate((el) => el.hasAttribute('open')))) await leads.getByText('Other carriers with recorded rate cards (practice)').click();
  await expect(leads).toContainText('PRIVATE-KES · simulated sample rate');
  await expect(leads).not.toContainText('PRIVATE-AUR');
  expect(app.errors).toEqual([]);
});
