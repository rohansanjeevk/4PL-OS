// A rate per kg keeps its decimals on the screens and in the letter (#1591), and the dispute button says what its dialog asks (#1589).
import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';

const D = 864e5;
const now = Date.now();
let n = 0;
const E = (x: object, id = '_new') => ({ id: `up${++n}`, aggregateId: id, shipmentId: id, occurredAt: now - 9 * D + n, recordedAt: now - 9 * D + n, source: 'manual', actor: 'ana', ws: 'live', ...x });
const at = (d: number) => now + d * D;
const events = [
  E({ type: 'REF_CLIENT_SET', client: { id: 'ORION', name: 'Orion Foods', short: 'Orion', sla: 'standard' } }),
  E({ type: 'REF_PARTY_SET', party: { id: 'SAFER', name: 'Safe Roads', kind: 'road', code: 'SAFER', feed: 'Email status' } }),
  E({ type: 'RATECARD_PUBLISHED', card: { id: 'rc:SAFER:BHW:GGN', version: 1, partyId: 'SAFER', from: 'BHW', to: 'GGN', mode: 'road', ccy: 'INR', basis: 'kg', base: { '*': 6.35 }, charges: [{ code: 'DOC', amount: 450.75, ccy: 'INR', per: 'shipment' }], validFrom: at(-30), validTo: at(300) } }),
  E({ type: 'FX_RATE_SET', ccy: 'USD', rate: 84.255, date: at(-9) }),
  E({ type: 'SHIPMENT_CREATED', plan: { ref: '4PL-UP1', refs: { LR: 'LR-UP1' }, clientId: 'ORION', incoterm: 'DAP', origin: 'BHW', destination: 'GGN', pieces: 10, weightKg: 4200, legs: [{ seq: 1, mode: 'road', partyId: 'SAFER', from: 'BHW', to: 'GGN', details: {}, milestones: [{ code: 'PICKED_UP', locationId: 'BHW', plannedAt: at(-6) }, { code: 'DELIVERED', locationId: 'GGN', plannedAt: at(-4) }] }] } }, 'UP1'),
  E({ type: 'INVOICE_RECEIVED', invoice: { id: 'UPI', number: 'SR-635', partyId: 'SAFER', date: now, ccy: 'INR', lines: [{ n: 1, code: 'BASE', description: 'Freight', ref: '4PL-UP1', amount: 30000.4 }], total: 30000.4 } }),
];
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const tab = async (page: Page, id: string, name: RegExp) => {
  const main = page.locator('main');
  if ((page.viewportSize()?.width ?? 0) < 768) await main.getByLabel('Tab', { exact: true }).selectOption(id);
  else await main.getByRole('button', { name }).first().click();
};

for (const [size, width, height] of [['1440', 1440, 1000], ['390', 390, 844]] as const)
  test(`a card at ₹6.35 a kg reads ₹6.35 in the list, the check and the letter, at ${size} px`, async ({ app, page }) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript((v) => {
      localStorage.setItem('fourpl.autoSim', '0');
      localStorage.setItem('fourpl.ws', 'live');
      localStorage.setItem('fourpl-os-local-v1', v);
    }, JSON.stringify({ 'events/live_new': { kind: 'batch', source: 'manual', label: 'A new company', events } }));
    await app.open('audit');
    const main = page.locator('main');
    await tab(page, 'cards', /^Rate cards/);
    await expect(main).toContainText('₹6.35 per kg');
    await expect(main).toContainText('₹450.75/shipment');
    await shot(page, `cards-${size}`);
    await tab(page, 'fx', /^Exchange rates/);
    await expect(main).toContainText('₹84.255');
    await shot(page, `fx-${size}`);

    await tab(page, 'invoices', /^Invoices/);
    await main.getByRole('button', { name: /SR-635/ }).first().click();
    await expect(main).toContainText('Rate card v1: ₹6.35 per kg × 4,200');
    const button = main.getByRole('button', { name: 'Dispute 1 line (₹3,330.40)' });
    await button.scrollIntoViewIfNeeded();
    await shot(page, `button-${size}`);
    await button.click();
    const letter = page.getByRole('dialog', { name: 'Dispute SR-635 · ₹3,330.40' });
    await expect(letter.getByLabel('Dispute text')).toHaveValue(/Billed ₹30,000\.40, payable ₹26,670, in dispute ₹3,330\.40\. Rate card v1: ₹6\.35 per kg × 4,200\./);
    await shot(page, `unit-letter-${size}`);
    expect(app.errors).toEqual([]);
  });
