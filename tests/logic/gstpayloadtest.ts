// Practice GST payload drafts, called directly: sandbox only, simulated, and every stated fact is
// checked before a draft is produced. Nothing here files or contacts a provider.
import { ok, done } from './_ok';
import { practiceEinvoice, practiceEinvoiceCancel, practiceEway, practiceEwayCancel, practiceEwayExtend, practiceEwayUpdateVehicle, type EinvoiceCancelInput, type EwayCancelInput, type EwayExtendInput, type EwayUpdateVehicleInput, type InvoiceInput, type EwayInput, type Party } from '../../src/kernel/gstpractice/payload';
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

const billed = {
  ...shipment,
  legs: [{ mode: 'road', from: 'BHW', to: 'BLR', details: { vehicle: 'MH12AB1234', ewayBill: '123456789012' } }],
} as unknown as ShipmentState;
const extend: EwayExtendInput = {
  shipment: billed, ewayBillNumber: '123456789012', vehicle: 'MH12AB1234',
  fromPlace: 'Pune', fromState: '27', remainingDistanceKm: 840,
  requestedAt: '2026-12-23T10:00Z', currentValidUntil: '2026-12-24T00:00Z', requestedValidUntil: '2026-12-26T00:00Z',
  reasonCode: 'accident', remarks: 'Held after an accident ahead',
};
const updateVehicle: EwayUpdateVehicleInput = {
  shipment: billed, ewayBillNumber: '123456789012', currentVehicle: 'MH12AB1234', newVehicle: 'KA05MN4321',
  fromPlace: 'Hubballi', fromState: '29', reasonCode: 'breakdown', remarks: 'Gearbox failure, load moved',
  transDocNumber: 'LR-9', transDocDate: '2026-12-23',
};
const cancel: EwayCancelInput = {
  shipment: billed, ewayBillNumber: '123456789012',
  generatedAt: '2026-12-22T08:00Z', cancelRequestedAt: '2026-12-22T20:00Z',
  reasonCode: 'order-cancelled', remarks: 'Customer cancelled the order',
};
const ext = practiceEwayExtend('sandbox', extend);
ok('a valid practice extension draft is simulated and carries the stated change',
  ext.simulated && ext.passesChecks && ext.data?.action === 'extend-validity' && ext.data?.ewbNo === '123456789012' &&
  ext.data?.extnRsnCode === 4 && ext.data?.remainingDistance === 840);
const upd = practiceEwayUpdateVehicle('sandbox', updateVehicle);
ok('a valid practice vehicle-update draft names both vehicles',
  upd.simulated && upd.passesChecks && upd.data?.vehicleNo === 'KA05MN4321' && upd.data?.previousVehicleNo === 'MH12AB1234' &&
  upd.data?.transDocDate === '23/12/2026');
const can = practiceEwayCancel('sandbox', cancel);
ok('a valid practice cancel draft is simulated and carries the reason',
  can.simulated && can.passesChecks && can.data?.action === 'cancel' && can.data?.cancelRsnCode === 2);
ok('lifecycle drafts refuse the live workspace', [practiceEwayExtend, practiceEwayUpdateVehicle, practiceEwayCancel].every((f, i) => {
  try { (f as (ws: string, x: unknown) => unknown)('live', [extend, updateVehicle, cancel][i]); return false; } catch { return true; }
}));
ok('lifecycle drafts refuse a bill the simulated shipment does not carry',
  !practiceEwayExtend('sandbox', { ...extend, ewayBillNumber: '210987654321' }).passesChecks &&
  !practiceEwayCancel('sandbox', { ...cancel, shipment }).passesChecks &&
  !practiceEwayUpdateVehicle('sandbox', { ...updateVehicle, shipment: { ...billed, events: [{ ws: 'live' }] } as unknown as ShipmentState }).passesChecks);
ok('extension refuses lapsed, backwards and ambiguous times',
  !practiceEwayExtend('sandbox', { ...extend, requestedAt: '2026-12-24T01:00Z' }).passesChecks &&
  !practiceEwayExtend('sandbox', { ...extend, requestedValidUntil: '2026-12-23T00:00Z' }).passesChecks &&
  !practiceEwayExtend('sandbox', { ...extend, currentValidUntil: '2026-02-30T00:00Z' }).passesChecks &&
  !practiceEwayExtend('sandbox', { ...extend, requestedAt: '2026-12-23T15:30+05:30' }).passesChecks);
ok('vehicle update refuses the same vehicle, a wrong current vehicle and loose plate formats',
  !practiceEwayUpdateVehicle('sandbox', { ...updateVehicle, newVehicle: 'MH12AB1234' }).passesChecks &&
  !practiceEwayUpdateVehicle('sandbox', { ...updateVehicle, currentVehicle: 'KA05MN4321' }).passesChecks &&
  ['ka05mn4321', 'KA 05 MN 4321', 'KA05MN432', 'KA05MN0000'].every(v =>
    !practiceEwayUpdateVehicle('sandbox', { ...updateVehicle, newVehicle: v }).passesChecks));
ok('cancel refuses stale and backwards requests',
  !practiceEwayCancel('sandbox', { ...cancel, cancelRequestedAt: '2026-12-23T09:00Z' }).passesChecks &&
  !practiceEwayCancel('sandbox', { ...cancel, cancelRequestedAt: '2026-12-22T07:00Z' }).passesChecks);
ok('lifecycle drafts fail closed on missing reasons, remarks and unsupported fields',
  !practiceEwayExtend('sandbox', { ...extend, reasonCode: 'weather' as EwayExtendInput['reasonCode'] }).passesChecks &&
  !practiceEwayUpdateVehicle('sandbox', { ...updateVehicle, remarks: ' ' }).passesChecks &&
  !practiceEwayCancel('sandbox', { ...cancel, reasonCode: 'other', remarks: '' }).passesChecks &&
  !practiceEwayExtend('sandbox', { ...extend, provider: 'gsp' } as EwayExtendInput).passesChecks &&
  !practiceEwayUpdateVehicle('sandbox', { ...updateVehicle, transDocNumber: undefined }).passesChecks);
const irnCancel: EinvoiceCancelInput = {
  invoice, shipments: [shipment], sellerGstin: MH, irn: 'a'.repeat(64),
  generatedAt: '2026-12-22T08:00Z', cancelRequestedAt: '2026-12-22T20:00Z',
  reasonCode: 'duplicate', remarks: 'Same invoice generated twice',
};
const ic = practiceEinvoiceCancel('sandbox', irnCancel);
ok('a valid practice IRN cancel draft is simulated and carries the reason',
  ic.simulated && ic.passesChecks && ic.data?.action === 'cancel-irn' && ic.data?.CnlRsn === '1' &&
  ic.data?.Irn === 'a'.repeat(64) && ic.data?.invoiceNumber === 'INV-1');
ok('IRN cancel refuses the live workspace', (() => {
  try { practiceEinvoiceCancel('live', irnCancel); return false; } catch { return true; }
})());
ok('IRN cancel refuses stale, backwards and non-UTC requests',
  !practiceEinvoiceCancel('sandbox', { ...irnCancel, cancelRequestedAt: '2026-12-23T09:00Z' }).passesChecks &&
  !practiceEinvoiceCancel('sandbox', { ...irnCancel, cancelRequestedAt: '2026-12-22T07:00Z' }).passesChecks &&
  !practiceEinvoiceCancel('sandbox', { ...irnCancel, generatedAt: '2026-12-22T13:30+05:30' }).passesChecks);
ok('IRN cancel fails closed on a bad IRN, wrong seller, unapproved invoice and unsupported fields',
  !practiceEinvoiceCancel('sandbox', { ...irnCancel, irn: 'A'.repeat(64) }).passesChecks &&
  !practiceEinvoiceCancel('sandbox', { ...irnCancel, irn: 'abc' }).passesChecks &&
  !practiceEinvoiceCancel('sandbox', { ...irnCancel, sellerGstin: KA }).passesChecks &&
  !practiceEinvoiceCancel('sandbox', { ...irnCancel, invoice: { ...invoice, status: 'draft' } as unknown as ClientInvoiceState }).passesChecks &&
  !practiceEinvoiceCancel('sandbox', { ...irnCancel, shipments: [{ ...shipment, events: [{ ws: 'live' }] } as unknown as ShipmentState] }).passesChecks &&
  !practiceEinvoiceCancel('sandbox', { ...irnCancel, reasonCode: 'weather' as EinvoiceCancelInput['reasonCode'] }).passesChecks &&
  !practiceEinvoiceCancel('sandbox', { ...irnCancel, provider: 'gsp' } as EinvoiceCancelInput).passesChecks);
done();
