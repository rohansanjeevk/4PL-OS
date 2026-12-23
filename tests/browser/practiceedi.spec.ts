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
