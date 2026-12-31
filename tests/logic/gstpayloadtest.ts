// Practice GST payload drafts, called directly: sandbox only, simulated, and every stated fact is
// checked before a draft is produced. Nothing here files or contacts a provider.
import { ok, done } from './_ok';
import { practiceEinvoice, practiceEway, type InvoiceInput, type EwayInput, type Party } from '../../src/kernel/gstpractice/payload';
import { gstinCheckChar } from '../../src/kernel/gst';
import type { ClientInvoiceState } from '../../src/kernel/billing';
import type { ShipmentState } from '../../src/kernel/types';

const MH = '27AAPFU0939F1ZV';
const KA = '29AABCA5678P1Z' + gstinCheckChar('29AABCA5678P1Z');
const seller: Party = { gstin: MH, name: 'Practice Seller', address: 'Andheri East', place: 'Mumbai', pin: 400059, state: '27' };
const buyer: Party = { gstin: KA, name: 'Practice Buyer', address: 'Whitefield', place: 'Bengaluru', pin: 560066, state: '29' };
const shipment = {
  id: 's1', plan: { sim: true }, events: [{ ws: 'sandbox' }],
  legs: [{ mode: 'road', from: 'BHW', to: 'BLR', details: { vehicle: 'MH12AB1234' } }],
} as unknown as ShipmentState;
const eway: EwayInput = {
  shipment, documentNumber: 'INV-1', documentDate: '2026-12-22', from: seller, to: buyer,
  goods: [{ name: 'Cartons', hsn: '4819', quantity: 10, unit: 'BOX', taxable: 10000, cgst: 0, sgst: 0, igst: 1800 }],
  distanceKm: 980, vehicle: 'MH12AB1234',
};

const draft = practiceEway('sandbox', eway);
ok('a valid practice e-way draft is simulated and passes its checks',
  draft.simulated && draft.passesChecks && draft.errors.length === 0 && draft.data?.docNo === 'INV-1');
ok('e-way draft carries the stated parties, vehicle and totals',
  draft.data?.fromGstin === MH && draft.data?.toGstin === KA && draft.data?.vehicleNo === 'MH12AB1234' &&
  draft.data?.totInvValue === 11800 && draft.data?.docDate === '22/12/2026');
ok('e-way draft refuses the live workspace', (() => {
  try { practiceEway('live', eway); return false; } catch { return true; }
})());
ok('e-way draft refuses a live event on the shipment',
  !practiceEway('sandbox', { ...eway, shipment: { ...shipment, events: [{ ws: 'live' }] } as unknown as ShipmentState }).passesChecks);
ok('e-way draft refuses tax heads that do not match the states',
  practiceEway('sandbox', { ...eway, goods: [{ ...eway.goods[0], cgst: 900, sgst: 900, igst: 0 }] }).errors
    .some((e) => e.includes('Tax heads')));
ok('e-way draft refuses a bad GSTIN, date and vehicle together',
  practiceEway('sandbox', { ...eway, from: { ...seller, gstin: '27AAPFU0939F1ZW' }, documentDate: '2026-02-30', vehicle: 'bad' })
    .errors.length >= 3);

const invoice = {
  id: 'inv1', number: 'INV-1', status: 'approved', subtotalInr: 10000, gstInr: 1800, totalInr: 11800,
  lines: [{ shipmentId: 's1', ref: 'SHP-1', deliveredAt: 0, amountInr: 10000, how: 'practice' }],
  gst: {
    kind: 'inter', supplierGstin: MH, supplierState: '27', recipientGstin: KA, recipientState: '29',
    placeOfSupply: '29', stateHead: 'SGST',
    lines: [{ sac: '9965', taxableInr: 10000, ratePct: 18, cgstInr: 0, sgstInr: 0, igstInr: 1800, taxInr: 1800, reverseCharge: false, rcmInr: 0 }],
  },
} as unknown as ClientInvoiceState;
const einvoice: InvoiceInput = {
  invoice, shipments: [shipment], documentDate: '2026-12-22', seller, buyer,
  items: [{ quantity: 1, unitPrice: 10000, unit: 'NOS' }],
};
const edraft = practiceEinvoice('sandbox', einvoice);
ok('a valid practice e-invoice draft is simulated and passes its checks',
  edraft.simulated && edraft.passesChecks && edraft.errors.length === 0);
ok('e-invoice draft carries version, parties and totals',
  (edraft.data as { Version?: string })?.Version === '1.1' &&
  JSON.stringify(edraft.data).includes(MH) && JSON.stringify(edraft.data).includes(KA) &&
  JSON.stringify(edraft.data).includes('"TotInvVal":11800'));
ok('e-invoice draft refuses the live workspace', (() => {
  try { practiceEinvoice('live', einvoice); return false; } catch { return true; }
})());
ok('e-invoice draft refuses an unapproved invoice',
  !practiceEinvoice('sandbox', { ...einvoice, invoice: { ...invoice, status: 'draft' } as ClientInvoiceState }).passesChecks);
ok('e-invoice draft refuses items that do not match the taxable amount',
  practiceEinvoice('sandbox', { ...einvoice, items: [{ quantity: 2, unitPrice: 10000, unit: 'NOS' }] }).errors
    .some((e) => e.includes('quantity and unit price')));
ok('e-invoice draft refuses parties that do not match the frozen invoice',
  practiceEinvoice('sandbox', { ...einvoice, buyer: { ...buyer, gstin: MH, state: '27' } }).errors
    .some((e) => e.includes('must match the frozen invoice')));

ok('e-way draft fails closed on cess, exempt, reverse-charge and zero-tax goods',
  [{ cess: 100 }, { exempt: true }, { reverseCharge: true }].every(extra =>
    !practiceEway('sandbox', { ...eway, goods: [{ ...eway.goods[0], ...extra }] }).passesChecks) &&
  !practiceEway('sandbox', { ...eway, goods: [{ ...eway.goods[0], igst: 0 }] }).passesChecks);
ok('e-invoice draft fails closed on cess, exempt, reverse-charge and zero-rated lines',
  [{ cess: 100 }, { exempt: true }, { reverseCharge: true }].every(extra =>
    !practiceEinvoice('sandbox', { ...einvoice, items: [{ ...einvoice.items[0], ...extra }] }).passesChecks) &&
  !practiceEinvoice('sandbox', { ...einvoice, invoice: { ...invoice, gstInr: 0, totalInr: 10000, gst: { ...invoice.gst!, lines: [{ ...invoice.gst!.lines[0], ratePct: 0, igstInr: 0, taxInr: 0 }] } } as unknown as ClientInvoiceState }).passesChecks &&
  !practiceEinvoice('sandbox', { ...einvoice, invoice: { ...invoice, gst: { ...invoice.gst!, lines: [{ ...invoice.gst!.lines[0], cessInr: 100 }] } } as unknown as ClientInvoiceState }).passesChecks);
done();
