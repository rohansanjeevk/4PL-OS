import { ok, done } from './_ok';
import { sources } from '../../src/kernel/sources';
const practiceGst = await sources.practiceGst.load(); // on demand, so the first screen does not carry it (#2123)
import { makePlan, creationEvent } from '../../src/kernel/sim';
import { LOC } from '../../src/kernel/ref';
import { project } from '../../src/kernel/projector';
import type { ClientInvoiceState } from '../../src/kernel/billing';
import type { ShipmentState } from '../../src/kernel/types';
import fixture from '../fixtures/gst/practice.json';
const now = Date.UTC(2026, 11, 20);
let ship: ShipmentState | undefined;
for (let i = 0; i < 500; i++) { const p = makePlan(i, 77, now); if (!p.plan.legs.some(l => l.mode === 'road' && LOC[l.from]?.country === 'IN' && LOC[l.to]?.country === 'IN')) continue; ship = project([creationEvent(p.id, p.plan, p.createdAt)], now).get(p.id); break; }
if (!ship) throw new Error('No simulated road shipment');
const input = { shipment: ship, documentNumber: 'PRACTICE-1', documentDate: '2026-12-19', from: fixture.seller, to: fixture.buyer, goods: fixture.goods, distanceKm: 100, vehicle: String(ship.legs.find(l => l.mode === 'road' && LOC[l.from]?.country === 'IN' && LOC[l.to]?.country === 'IN')!.details.vehicle) };
const road = practiceGst.practiceEway('sandbox', input);
ok('no GST provider connected', sources.practiceGst.enabled === false);
ok('simulated e-way data carries stated shipment document, vehicle and explicit goods', road.passesChecks && road.simulated && road.data?.docNo === 'PRACTICE-1' && road.data?.vehicleNo === input.vehicle && road.data?.totInvValue === 1180);
ok('missing state, invalid date or vehicle, and tax mismatch are refused', !practiceGst.practiceEway('sandbox', { ...input, from: { ...input.from, state: '29' } }).passesChecks && !practiceGst.practiceEway('sandbox', { ...input, documentDate: '2026-02-30' }).passesChecks && !practiceGst.practiceEway('sandbox', { ...input, vehicle: '' }).passesChecks && !practiceGst.practiceEway('sandbox', { ...input, goods: [{ ...input.goods[0], cgst: 90 }] }).passesChecks);
ok('live shipment is refused even in sandbox', !practiceGst.practiceEway('sandbox', { ...input, shipment: { ...ship, events: ship.events.map(e => ({ ...e, ws: 'live' as const })) } }).passesChecks);
const invoice = { id: 'i1', number: 'SIM-1', status: 'approved', lines: [{ shipmentId: ship.id, ref: 'SIM', deliveredAt: now, amountInr: 1000, how: 'practice' }], subtotalInr: 1000, gstInr: 180, totalInr: 1180, gst: { kind: 'inter', supplierGstin: fixture.seller.gstin, recipientGstin: fixture.buyer.gstin, supplierState: '27', recipientState: '29', placeOfSupply: '29', stateHead: 'SGST', lines: [{ sac: '9965', taxableInr: 1000, ratePct: 18, cgstInr: 0, sgstInr: 0, igstInr: 180, taxInr: 180, reverseCharge: false, rcmInr: 0 }] } } as unknown as ClientInvoiceState;
const ei = { invoice, shipments: [ship], documentDate: '2026-12-19', seller: fixture.seller, buyer: fixture.buyer, items: [{ quantity: 1, unitPrice: 1000, unit: 'NOS' }] };
const draft = practiceGst.practiceEinvoice('sandbox', ei);
ok('approved simulated invoice gives GST 1.1 draft with matching totals', draft.passesChecks && draft.data?.Version === '1.1' && (draft.data?.ValDtls as { TotInvVal: number }).TotInvVal === 1180);
ok('draft, totals, party mismatch and missing item facts are refused', !practiceGst.practiceEinvoice('sandbox', { ...ei, invoice: { ...invoice, status: 'draft' } }).passesChecks && !practiceGst.practiceEinvoice('sandbox', { ...ei, invoice: { ...invoice, totalInr: 1000 } }).passesChecks && !practiceGst.practiceEinvoice('sandbox', { ...ei, buyer: fixture.seller }).passesChecks && !practiceGst.practiceEinvoice('sandbox', { ...ei, items: [] }).passesChecks);
const badSplit = { ...invoice, gst: { ...invoice.gst!, lines: [{ ...invoice.gst!.lines[0], ratePct: 5 }] } };
ok('an inconsistent GST rate and frozen tax split is refused', !practiceGst.practiceEinvoice('sandbox', { ...ei, invoice: badSplit }).passesChecks);
let denied = 0; try { practiceGst.practiceEway('live', input); } catch { denied++; } try { practiceGst.practiceEinvoice('live', ei); } catch { denied++; }
ok('live workspace refuses both draft builders', denied === 2);
done();
