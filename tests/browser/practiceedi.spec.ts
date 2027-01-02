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
  await expect(panel.getByLabel('Practice EDI tender')).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Preview 990 acceptance' })).toBeDisabled();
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

test('a synthetic 990 is reviewed without recording a tender response', async ({ app }) => {
  const { page } = app;
  const now = Date.now();
  const { bookingLoad } = await import('../../src/kernel/lessons/newcases');
  const practice = bookingLoad({ learner: 'u', lessonId: 'edi-review', attempt: 1, now });
  const loadId = String(practice.facts.loadId);
  const tenderId = 'edi-practice-tender';
  const tender = { id: 'edi-sent', aggregateId: loadId, shipmentId: loadId, type: 'TENDER_SENT', tender: { id: tenderId, loadId, legSeq: 1, partyId: 'TCI', rank: 1, rate: 100, ccy: 'INR', rateInr: 100, expiresAt: now + 3600_000 }, occurredAt: now, recordedAt: now, source: 'sim', actor: 'sim' };
  await page.addInitScript(([key, value]) => {
    localStorage.setItem('fourpl.autoSim', '0');
    if (!localStorage.getItem(key)) localStorage.setItem(key, value);
  }, ['fourpl-os-local-v1', JSON.stringify({ 'events/edi-practice': { kind: 'batch', source: 'sim', label: 'Practice tender', events: [...practice.events, tender] } })] as const);
  await app.open('intake');
  await page.getByRole('button', { name: 'Import a file' }).click();
  const panel = page.getByRole('region', { name: 'Practice EDI examples' });
  const choose = panel.getByLabel('Practice EDI tender');
  await expect(choose.locator('option').nth(1)).toBeAttached();
  await choose.selectOption({ index: 1 });
  await panel.getByRole('button', { name: 'Preview 990 acceptance' }).click();
  await expect(panel.getByRole('status')).toContainText('accepts');
  await expect(panel.getByRole('status')).toContainText('no response was recorded');
  await panel.getByRole('button', { name: 'Preview 990 decline' }).click();
  await expect(panel.getByRole('status')).toContainText('declines');
  const responses = await page.evaluate((id) => Object.values(JSON.parse(localStorage.getItem('fourpl-os-local-v1') ?? '{}') as Record<string, { event?: { type: string; tenderId?: string }; events?: { type: string; tenderId?: string }[] }>).flatMap(d => d.event ? [d.event] : (d.events ?? [])).filter(e => e.type === 'TENDER_RESPONSE' && e.tenderId === id).length, tenderId);
  expect(responses).toBe(0);
  expect(app.errors).toEqual([]);
});

test('a practice 990 preview follows the earlier-day view', async ({ app }) => {
  const { page } = app;
  // This tender was open in the past view, but has expired at the real clock.
  const sent = Date.now() - 90 * 60_000;
  const viewed = sent + 30 * 60_000;
  const { bookingLoad } = await import('../../src/kernel/lessons/newcases');
  const practice = bookingLoad({ learner: 'u', lessonId: 'edi-past-review', attempt: 1, now: sent });
  const loadId = String(practice.facts.loadId);
  const tender = { id: 'edi-past-sent', aggregateId: loadId, shipmentId: loadId, type: 'TENDER_SENT', tender: { id: 'edi-past-tender', loadId, legSeq: 1, partyId: 'TCI', rank: 1, rate: 100, ccy: 'INR', rateInr: 100, expiresAt: sent + 60 * 60_000 }, occurredAt: sent, recordedAt: sent, source: 'sim', actor: 'sim' };
  await page.addInitScript(([key, value]) => {
    localStorage.setItem('fourpl.autoSim', '0');
    localStorage.setItem(key, value);
  }, ['fourpl-os-local-v1', JSON.stringify({ 'events/edi-past': { kind: 'batch', source: 'sim', label: 'Practice tender', events: [...practice.events, tender] } })] as const);
  await app.open('intake');
  await page.getByRole('button', { name: /^Earlier day/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Open an earlier day' });
  const date = await page.evaluate((t) => {
    const d = new Date(t), p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  }, viewed);
  await dialog.getByLabel('Day and time').fill(date);
  await dialog.getByRole('button', { name: 'Open that moment' }).click();
  await expect(page.getByRole('status', { name: 'Looking at an earlier day' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Import a file' }).click();
  const panel = page.getByRole('region', { name: 'Practice EDI examples' });
  const choose = panel.getByLabel('Practice EDI tender');
  await expect(choose.locator('option').nth(1)).toBeAttached();
  await choose.selectOption({ index: 1 });
  await panel.getByRole('button', { name: 'Preview 990 acceptance' }).click();
  await expect(panel.getByRole('status')).toContainText('accepts');
  await expect(panel.getByRole('status')).toContainText('no response was recorded');
  expect(app.errors).toEqual([]);
});

test('synthetic 945, 856 and 940 previews record nothing', async ({ app }) => {
  const { page } = app;
  await page.addInitScript(() => localStorage.setItem('fourpl.autoSim', '0'));
  await app.open('intake');
  await page.getByRole('button', { name: 'Import a file' }).click();
  const panel = page.getByRole('region', { name: 'Practice EDI examples' });
  const warehouse = panel.getByRole('region', { name: 'Practice warehouse EDI previews' });
  const storedEvents = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('fourpl-os-local-v1') ?? '{}') as Record<string, { event?: unknown; events?: unknown[] }>).reduce((n, d) => n + (d.event ? 1 : (d.events?.length ?? 0)), 0));
  const before = await storedEvents();
  await warehouse.getByRole('button', { name: 'Preview 945 sample' }).click();
  await expect(warehouse.getByRole('status')).toContainText('SIM-ORDER-945');
  await expect(warehouse.getByRole('status')).toContainText('SIM-SHIPMENT-945');
  await expect(warehouse.getByRole('status')).toContainText('SIMULATED SHIP-TO');
  await expect(warehouse.getByRole('status')).toContainText('10 EA of SIM-SKU-001');
  await expect(warehouse.getByRole('status')).toContainText('Total 15 EA');
  await expect(warehouse.getByRole('status')).toContainText('nothing was recorded and no stock movement was recorded');
  await warehouse.getByRole('button', { name: 'Preview 856 sample' }).click();
  await expect(warehouse.getByRole('status')).toContainText('SIM-SHIPMENT-856');
  await expect(warehouse.getByRole('status')).toContainText('SIM-PO-856');
  await expect(warehouse.getByRole('status')).toContainText('SIMULATED SHIP-TO');
  await expect(warehouse.getByRole('status')).toContainText('5 EA of SIM-SKU-002');
  await expect(warehouse.getByRole('status')).toContainText('Total 15 EA');
  await expect(warehouse.getByRole('status')).toContainText('nothing was recorded and no receipt was recorded');
  await warehouse.getByRole('button', { name: 'Preview 940 sample' }).click();
  await expect(warehouse.getByRole('status')).toContainText('SIM-ORDER-940');
  await expect(warehouse.getByRole('status')).toContainText('SIM-PO-940');
  await expect(warehouse.getByRole('status')).toContainText('SIMULATED SHIP-TO');
  await expect(warehouse.getByRole('status')).toContainText('10 EA of SIM-SKU-001');
  await expect(warehouse.getByRole('status')).toContainText('Total 15 EA');
  await expect(warehouse.getByRole('status')).toContainText('nothing was recorded, no shipping order was recorded');
  expect(await storedEvents()).toBe(before);
  expect(app.errors).toEqual([]);
});

test('synthetic 214 and IFTSTA previews record nothing', async ({ app }) => {
  const { page } = app;
  await page.addInitScript(() => localStorage.setItem('fourpl.autoSim', '0'));
  await app.open('intake');
  await page.getByRole('button', { name: 'Import a file' }).click();
  const panel = page.getByRole('region', { name: 'Practice EDI examples' });
  const status = panel.getByRole('region', { name: 'Practice status EDI previews' });
  const storedEvents = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('fourpl-os-local-v1') ?? '{}') as Record<string, { event?: unknown; events?: unknown[] }>).reduce((n, d) => n + (d.event ? 1 : (d.events?.length ?? 0)), 0));
  const before = await storedEvents();
  await status.getByRole('button', { name: 'Preview 214 sample' }).click();
  await expect(status.getByRole('status')).toContainText('Simulated X12 214 status');
  await expect(status.getByRole('status')).toContainText('LBD778899');
  await expect(status.getByRole('status')).toContainText('picked up at INNSA');
  await expect(status.getByRole('status')).toContainText('nothing was recorded, and no milestone or staging item was recorded');
  await status.getByRole('button', { name: 'Preview IFTSTA sample' }).click();
  await expect(status.getByRole('status')).toContainText('Simulated IFTSTA status');
  await expect(status.getByRole('status')).toContainText('HLXU1111111');
  await expect(status.getByRole('status')).toContainText('loaded at INNSA');
  await expect(status.getByRole('status')).toContainText('nothing was recorded, and no milestone or staging item was recorded');
  expect(await storedEvents()).toBe(before);
  expect(app.errors).toEqual([]);
});

test('a synthetic 204 preview records no booking', async ({ app }) => {
  const { page } = app;
  await page.addInitScript(() => localStorage.setItem('fourpl.autoSim', '0'));
  await app.open('intake');
  await page.getByRole('button', { name: 'Import a file' }).click();
  const panel = page.getByRole('region', { name: 'Practice EDI examples' });
  const tender = panel.getByRole('region', { name: 'Practice load tender EDI preview' });
  const storedEvents = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('fourpl-os-local-v1') ?? '{}') as Record<string, { event?: unknown; events?: unknown[] }>).reduce((n, d) => n + (d.event ? 1 : (d.events?.length ?? 0)), 0));
  const before = await storedEvents();
  await tender.getByRole('button', { name: 'Preview 204 sample' }).click();
  await expect(tender.getByRole('status')).toContainText('Simulated X12 204 load tender');
  await expect(tender.getByRole('status')).toContainText('SIM-LOAD-204');
  await expect(tender.getByRole('status')).toContainText('SIM-PO-204');
  await expect(tender.getByRole('status')).toContainText('load at SIMULATED SHIP-FROM on 2026-12-18 (1500 L, 15 pieces)');
  await expect(tender.getByRole('status')).toContainText('unload at SIMULATED SHIP-TO on 2026-12-20 (1500 L, 15 pieces)');
  await expect(tender.getByRole('status')).toContainText('Total 1500 L, 15 pieces');
  await expect(tender.getByRole('status')).toContainText('nothing was recorded, and no booking, award or staging item was recorded');
  expect(await storedEvents()).toBe(before);
  expect(app.errors).toEqual([]);
});

test('a synthetic DESADV preview records no receipt', async ({ app }) => {
  const { page } = app;
  await page.addInitScript(() => localStorage.setItem('fourpl.autoSim', '0'));
  await app.open('intake');
  await page.getByRole('button', { name: 'Import a file' }).click();
  const panel = page.getByRole('region', { name: 'Practice EDI examples' });
  const despatch = panel.getByRole('region', { name: 'Practice despatch advice EDI preview' });
  const storedEvents = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('fourpl-os-local-v1') ?? '{}') as Record<string, { event?: unknown; events?: unknown[] }>).reduce((n, d) => n + (d.event ? 1 : (d.events?.length ?? 0)), 0));
  const before = await storedEvents();
  await despatch.getByRole('button', { name: 'Preview DESADV sample' }).click();
  await expect(despatch.getByRole('status')).toContainText('Simulated EDIFACT DESADV despatch advice');
  await expect(despatch.getByRole('status')).toContainText('SIM-DESPATCH-DESADV');
  await expect(despatch.getByRole('status')).toContainText('SIM-PO-DESADV');
  await expect(despatch.getByRole('status')).toContainText('despatched 2026-12-16 from SIMULATED SHIP-FROM to SIMULATED SHIP-TO');
  await expect(despatch.getByRole('status')).toContainText('10 PCE of SIM-SKU-001');
  await expect(despatch.getByRole('status')).toContainText('5 PCE of SIM-SKU-002');
  await expect(despatch.getByRole('status')).toContainText('Total 15 PCE');
  await expect(despatch.getByRole('status')).toContainText('nothing was recorded, and no receipt, stock movement, staging item or booking was recorded');
  expect(await storedEvents()).toBe(before);
  expect(app.errors).toEqual([]);
});

test('a synthetic IFTMIN preview records no booking', async ({ app }) => {
  const { page } = app;
  await page.addInitScript(() => localStorage.setItem('fourpl.autoSim', '0'));
  await app.open('intake');
  await page.getByRole('button', { name: 'Import a file' }).click();
  const panel = page.getByRole('region', { name: 'Practice EDI examples' });
  const instruction = panel.getByRole('region', { name: 'Practice transport instruction EDI preview' });
  const storedEvents = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('fourpl-os-local-v1') ?? '{}') as Record<string, { event?: unknown; events?: unknown[] }>).reduce((n, d) => n + (d.event ? 1 : (d.events?.length ?? 0)), 0));
  const before = await storedEvents();
  await instruction.getByRole('button', { name: 'Preview IFTMIN sample' }).click();
  await expect(instruction.getByRole('status')).toContainText('Simulated EDIFACT IFTMIN transport instruction');
  await expect(instruction.getByRole('status')).toContainText('SIM-INSTRUCTION-IFTMIN');
  await expect(instruction.getByRole('status')).toContainText('SIM-PO-IFTMIN');
  await expect(instruction.getByRole('status')).toContainText('SIM-JOURNEY-IFTMIN');
  await expect(instruction.getByRole('status')).toContainText('Shipment 2026-12-18 from SIMULATED CONSIGNOR (INBOM SIMULATED LOAD PLACE) to SIMULATED CONSIGNEE (INDEL SIMULATED DISCHARGE PLACE), delivery 2026-12-20');
  await expect(instruction.getByRole('status')).toContainText('Equipment SIMU1234567 (45G1)');
  await expect(instruction.getByRole('status')).toContainText('10 CT (1000 kg)');
  await expect(instruction.getByRole('status')).toContainText('5 CT (500 kg)');
  await expect(instruction.getByRole('status')).toContainText('Total 15 CT, 1500 kg');
  await expect(instruction.getByRole('status')).toContainText('nothing was recorded, and no booking, award or staging item was recorded');
  expect(await storedEvents()).toBe(before);
  expect(app.errors).toEqual([]);
});

test('synthetic 210 and INVOIC previews record no invoice', async ({ app }) => {
  const { page } = app;
  await page.addInitScript(() => localStorage.setItem('fourpl.autoSim', '0'));
  await app.open();
  await page.getByRole('button', { name: 'Generate 100 simulated shipments' }).click();
  await expect(page.getByRole('button', { name: 'Generate 100 simulated shipments' })).toBeHidden({ timeout: 60_000 });
  await app.open('intake');
  await page.getByRole('button', { name: 'Import a file' }).click();
  const panel = page.getByRole('region', { name: 'Practice EDI examples' });
  const invoices = panel.getByRole('region', { name: 'Practice invoice EDI previews' });
  await expect(invoices.getByRole('button', { name: 'Preview 210 sample' })).toBeDisabled();
  await expect(panel.getByLabel('Practice EDI shipment').locator('option').nth(1)).toBeAttached();
  const ref = await panel.getByLabel('Practice EDI shipment').locator('option').nth(1).textContent();
  await panel.getByLabel('Practice EDI shipment').selectOption({ index: 1 });
  const storedEvents = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('fourpl-os-local-v1') ?? '{}') as Record<string, { event?: unknown; events?: unknown[] }>).reduce((n, d) => n + (d.event ? 1 : (d.events?.length ?? 0)), 0));
  // a few seconds after the first shipments the sandbox adds its sample rate cards; count once they are saved
  await expect.poll(() => page.evaluate(() => localStorage.getItem('fourpl-os-local-v1')?.includes('RATECARD_PUBLISHED')), { timeout: 30_000 }).toBe(true);
  const before = await storedEvents();
  await invoices.getByRole('button', { name: 'Preview 210 sample' }).click();
  await expect(invoices.getByRole('status')).toContainText(`Simulated X12 210 freight invoice SIMINV210 for ${ref}`);
  await expect(invoices.getByRole('status')).toContainText('Linehaul USD 350, Fuel surcharge USD 100. Total USD 450');
  await expect(invoices.getByRole('status')).toContainText('nothing was recorded, and no invoice was added to Freight audit');
  await invoices.getByRole('button', { name: 'Preview INVOIC sample' }).click();
  await expect(invoices.getByRole('status')).toContainText(`Simulated INVOIC freight invoice SIMINV001 for ${ref}`);
  await expect(invoices.getByRole('status')).toContainText('Ocean freight USD 1450. Total USD 1450');
  await expect(invoices.getByRole('status')).toContainText('nothing was recorded, and no invoice was added to Freight audit');
  expect(await storedEvents()).toBe(before);
  expect(app.errors).toEqual([]);
});

test('a synthetic 997 preview records no acknowledgement', async ({ app }) => {
  const { page } = app;
  await page.addInitScript(() => localStorage.setItem('fourpl.autoSim', '0'));
  await app.open('intake');
  await page.getByRole('button', { name: 'Import a file' }).click();
  const panel = page.getByRole('region', { name: 'Practice EDI examples' });
  const ack = panel.getByRole('region', { name: 'Practice functional acknowledgement EDI preview' });
  const storedEvents = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('fourpl-os-local-v1') ?? '{}') as Record<string, { event?: unknown; events?: unknown[] }>).reduce((n, d) => n + (d.event ? 1 : (d.events?.length ?? 0)), 0));
  const before = await storedEvents();
  await ack.getByRole('button', { name: 'Preview 997 sample' }).click();
  await expect(ack.getByRole('status')).toContainText('Simulated X12 997 functional acknowledgement');
  await expect(ack.getByRole('status')).toContainText('group SM, group control 905, accepted');
  await expect(ack.getByRole('status')).toContainText('Transaction sets included 1, received 1, accepted 1');
  await expect(ack.getByRole('status')).toContainText('nothing was recorded, and no acknowledgement was accepted or rejected');
  expect(await storedEvents()).toBe(before);
  expect(app.errors).toEqual([]);
});

test('a synthetic 315 preview records no milestone', async ({ app }) => {
  const { page } = app;
  await page.addInitScript(() => localStorage.setItem('fourpl.autoSim', '0'));
  await app.open('intake');
  await page.getByRole('button', { name: 'Import a file' }).click();
  const panel = page.getByRole('region', { name: 'Practice EDI examples' });
  const ocean = panel.getByRole('region', { name: 'Practice ocean status EDI preview' });
  const storedEvents = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('fourpl-os-local-v1') ?? '{}') as Record<string, { event?: unknown; events?: unknown[] }>).reduce((n, d) => n + (d.event ? 1 : (d.events?.length ?? 0)), 0));
  const before = await storedEvents();
  await ocean.getByRole('button', { name: 'Preview 315 sample' }).click();
  await expect(ocean.getByRole('status')).toContainText('Simulated X12 315 ocean status');
  await expect(ocean.getByRole('status')).toContainText('loaded on vessel at INNSA SIMULATED LOAD PORT on 2026-12-16 0600');
  await expect(ocean.getByRole('status')).toContainText('Equipment SIMU1234567 (45G1, laden)');
  await expect(ocean.getByRole('status')).toContainText('bill of lading SIM-BOL-315, booking SIM-BOOKING-315');
  await expect(ocean.getByRole('status')).toContainText('vessel SIMULATED VESSEL (SIM001, voyage SIMVOY1)');
  await expect(ocean.getByRole('status')).toContainText('nothing was recorded, and no milestone or staging item was recorded');
  expect(await storedEvents()).toBe(before);
  expect(app.errors).toEqual([]);
});

test('a synthetic APERAK preview records no error or acknowledgement', async ({ app }) => {
  const { page } = app;
  await page.addInitScript(() => localStorage.setItem('fourpl.autoSim', '0'));
  await app.open('intake');
  await page.getByRole('button', { name: 'Import a file' }).click();
  const panel = page.getByRole('region', { name: 'Practice EDI examples' });
  const aperak = panel.getByRole('region', { name: 'Practice application error EDI preview' });
  const storedEvents = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('fourpl-os-local-v1') ?? '{}') as Record<string, { event?: unknown; events?: unknown[] }>).reduce((n, d) => n + (d.event ? 1 : (d.events?.length ?? 0)), 0));
  const before = await storedEvents();
  await aperak.getByRole('button', { name: 'Preview APERAK sample' }).click();
  await expect(aperak.getByRole('status')).toContainText('Simulated EDIFACT APERAK application error');
  await expect(aperak.getByRole('status')).toContainText('document SIM-APERAK-001 dated 2026-12-16, original order SIM-PO-APERAK');
  await expect(aperak.getByRole('status')).toContainText('Error SIM001 on line 1: SIMULATED APPLICATION ERROR');
  await expect(aperak.getByRole('status')).toContainText('nothing was recorded, and no error or acknowledgement was recorded');
  expect(await storedEvents()).toBe(before);
  expect(app.errors).toEqual([]);
});

test('a synthetic IFCSUM preview records no consolidation', async ({ app }) => {
  const { page } = app;
  await page.addInitScript(() => localStorage.setItem('fourpl.autoSim', '0'));
  await app.open('intake');
  await page.getByRole('button', { name: 'Import a file' }).click();
  const panel = page.getByRole('region', { name: 'Practice EDI examples' });
  const ifcsum = panel.getByRole('region', { name: 'Practice consolidation summary EDI preview' });
  const storedEvents = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('fourpl-os-local-v1') ?? '{}') as Record<string, { event?: unknown; events?: unknown[] }>).reduce((n, d) => n + (d.event ? 1 : (d.events?.length ?? 0)), 0));
  const before = await storedEvents();
  await ifcsum.getByRole('button', { name: 'Preview IFCSUM sample' }).click();
  await expect(ifcsum.getByRole('status')).toContainText('Simulated EDIFACT IFCSUM consolidation summary');
  await expect(ifcsum.getByRole('status')).toContainText('document SIM-CONSOLIDATION-001 dated 2026-12-16, journey SIM-JOURNEY-IFCSUM by road');
  await expect(ifcsum.getByRole('status')).toContainText('SIM-CONSIGNMENT-001: 10 CT, 1000 kg; SIM-CONSIGNMENT-002: 5 CT, 500 kg');
  await expect(ifcsum.getByRole('status')).toContainText('Total 15 CT, 1500 kg');
  await expect(ifcsum.getByRole('status')).toContainText('nothing was recorded, and no consolidation or staging item was recorded');
  expect(await storedEvents()).toBe(before);
  expect(app.errors).toEqual([]);
});

test('a synthetic 211 preview records no bill of lading', async ({ app }) => {
  const { page } = app;
  await page.addInitScript(() => localStorage.setItem('fourpl.autoSim', '0'));
  await app.open('intake');
  await page.getByRole('button', { name: 'Import a file' }).click();
  const panel = page.getByRole('region', { name: 'Practice EDI examples' });
  const bol = panel.getByRole('region', { name: 'Practice bill of lading EDI preview' });
  const storedEvents = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('fourpl-os-local-v1') ?? '{}') as Record<string, { event?: unknown; events?: unknown[] }>).reduce((n, d) => n + (d.event ? 1 : (d.events?.length ?? 0)), 0));
  const before = await storedEvents();
  await bol.getByRole('button', { name: 'Preview 211 sample' }).click();
  await expect(bol.getByRole('status')).toContainText('Simulated X12 211 bill of lading');
  await expect(bol.getByRole('status')).toContainText('SIM-BOL-211 dated 2026-12-16 0600, carrier SIMC, prepaid');
  await expect(bol.getByRole('status')).toContainText('SIMULATED GOODS ONE: 10 CT, 1000 kg, class 70; SIMULATED GOODS TWO: 5 CT, 500 kg, class 70');
  await expect(bol.getByRole('status')).toContainText('Total 15 CT, 1500 kg');
  await expect(bol.getByRole('status')).toContainText('nothing was recorded, and no bill of lading or booking was recorded');
  expect(await storedEvents()).toBe(before);
  expect(app.errors).toEqual([]);
});

test('a synthetic IFTSAI preview records no schedule', async ({ app }) => {
  const { page } = app;
  await page.addInitScript(() => localStorage.setItem('fourpl.autoSim', '0'));
  await app.open('intake');
  await page.getByRole('button', { name: 'Import a file' }).click();
  const panel = page.getByRole('region', { name: 'Practice EDI examples' });
  const schedule = panel.getByRole('region', { name: 'Practice forwarding schedule EDI preview' });
  const storedEvents = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('fourpl-os-local-v1') ?? '{}') as Record<string, { event?: unknown; events?: unknown[] }>).reduce((n, d) => n + (d.event ? 1 : (d.events?.length ?? 0)), 0));
  const before = await storedEvents();
  await schedule.getByRole('button', { name: 'Preview IFTSAI sample' }).click();
  await expect(schedule.getByRole('status')).toContainText('Simulated EDIFACT IFTSAI forwarding schedule');
  await expect(schedule.getByRole('status')).toContainText('SIM-SCHEDULE-001 dated 2026-12-16, voyage SIMVOY1 by maritime');
  await expect(schedule.getByRole('status')).toContainText('SIMULATED LOAD PORT (INNSA) to SIMULATED DISCHARGE PORT (INMUN), departing 2026-12-18, arriving 2026-12-20');
  await expect(schedule.getByRole('status')).toContainText('nothing was recorded, and no schedule or booking was recorded');
  expect(await storedEvents()).toBe(before);
  expect(app.errors).toEqual([]);
});

test('a synthetic COPARN preview records no release or return', async ({ app }) => {
  const { page } = app;
  await page.addInitScript(() => localStorage.setItem('fourpl.autoSim', '0'));
  await app.open('intake');
  await page.getByRole('button', { name: 'Import a file' }).click();
  const panel = page.getByRole('region', { name: 'Practice EDI examples' });
  const announcement = panel.getByRole('region', { name: 'Practice container announcement EDI preview' });
  const storedEvents = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('fourpl-os-local-v1') ?? '{}') as Record<string, { event?: unknown; events?: unknown[] }>).reduce((n, d) => n + (d.event ? 1 : (d.events?.length ?? 0)), 0));
  const before = await storedEvents();
  await announcement.getByRole('button', { name: 'Preview COPARN sample' }).click();
  await expect(announcement.getByRole('status')).toContainText('Simulated EDIFACT COPARN container announcement');
  await expect(announcement.getByRole('status')).toContainText('document SIM-COPARN-001 dated 2026-12-16, booking SIM-BOOKING-COPARN, carrier SIMULATED CARRIER');
  await expect(announcement.getByRole('status')).toContainText('Release empty containers at SIMULATED RELEASE DEPOT (INNSA) on 2026-12-18, return to SIMULATED RETURN DEPOT (INMUN) by 2026-12-25');
  await expect(announcement.getByRole('status')).toContainText('Containers: SIMU1234567 (45G1), SIMU7654321 (22G1)');
  await expect(announcement.getByRole('status')).toContainText('nothing was recorded, and no container release, return or booking was recorded');
  expect(await storedEvents()).toBe(before);
  expect(app.errors).toEqual([]);
});

test('a synthetic X12 300 preview records no booking', async ({ app }) => {
  const { page } = app;
  await page.addInitScript(() => localStorage.setItem('fourpl.autoSim', '0'));
  await app.open('intake');
  await page.getByRole('button', { name: 'Import a file' }).click();
  const panel = page.getByRole('region', { name: 'Practice EDI examples' });
  const booking = panel.getByRole('region', { name: 'Practice ocean booking request EDI preview' });
  const storedEvents = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('fourpl-os-local-v1') ?? '{}') as Record<string, { event?: unknown; events?: unknown[] }>).reduce((n, d) => n + (d.event ? 1 : (d.events?.length ?? 0)), 0));
  const before = await storedEvents();
  await booking.getByRole('button', { name: 'Preview 300 sample' }).click();
  await expect(booking.getByRole('status')).toContainText('Simulated X12 300 ocean booking request');
  await expect(booking.getByRole('status')).toContainText('booking SIM-BOOKING-300, purchase order SIM-PO-300, carrier SIMC, prepaid');
  await expect(booking.getByRole('status')).toContainText('SIMULATED LOAD PORT (INNSA) to SIMULATED DISCHARGE PORT (INMUN), requested ship 2026-12-18, requested delivery 2026-12-25');
  await expect(booking.getByRole('status')).toContainText('Equipment: 2 × SIMU1234567 (45G1), 1 × SIMU7654321 (22G1). Total 3');
  await expect(booking.getByRole('status')).toContainText('nothing was recorded, and no booking was recorded');
  expect(await storedEvents()).toBe(before);
  expect(app.errors).toEqual([]);
});
