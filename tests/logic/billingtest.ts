// Client billing: revenue from rates, margin, invoices that a person approves.
import { revenueFor, draftInvoice, projectBilling, sampleClientRates, type BillRow, type ClientRate } from '../../src/kernel/billing';
import { MEASURE, type Row } from '../../src/kernel/metrics';
import { explain } from '../../src/kernel/explain';
import { DIMENSION } from '../../src/kernel/metrics';
import { manualLegs } from '../../src/kernel/work';
import { project } from '../../src/kernel/projector';
import { distanceKm } from '../../src/kernel/sim';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

let fails = 0;
const ok = (name: string, cond: boolean, extra = '') => {
  if (!cond) fails++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${extra ? ` | ${extra}` : ''}`);
};
const D = 864e5, H = 36e5, now = Date.UTC(2026, 11, 15, 10);
const near = (a: number, b: number) => Math.abs(a - b) < 0.01;
const base = (id: string, t: number, actor = 'u1') => ({ id, aggregateId: '_billing', shipmentId: '_billing', occurredAt: t, recordedAt: t, source: 'manual' as const, actor });

// one delivered two-leg shipment: ocean Shanghai to Nhava Sheva, road on to Bhiwandi
const mkShip = (id: string, client: string, deliveredAt: number): ShipmentState => {
  const legs = manualLegs([
    { mode: 'ocean', partyId: 'MAEU', from: 'CNSHA', to: 'INNSA', departAt: deliveredAt - 25 * D, arriveAt: deliveredAt - 5 * D, customs: true },
    { mode: 'road', partyId: 'DLV', from: 'INNSA', to: 'BHW', departAt: deliveredAt - 8 * H, arriveAt: deliveredAt },
  ]);
  legs[0].details.equipment = '40HC';
  const plan = { ref: `REF-${id}`, clientId: client, origin: 'CNSHA', destination: 'BHW', incoterm: 'DAP', refs: {}, legs, weightKg: 8000, pieces: 10 };
  const ev: KernelEvent[] = [{ id: `c${id}`, aggregateId: id, shipmentId: id, type: 'SHIPMENT_CREATED', plan, occurredAt: deliveredAt - 30 * D, recordedAt: deliveredAt - 30 * D, source: 'manual', actor: 'u1' } as KernelEvent];
  const s = project(ev, now).get(id)!;
  return { ...s, actualDelivery: deliveredAt };
};
const s1 = mkShip('S1', 'ACME', now - 3 * D);
const cost = (seq: number) => (seq === 1 ? 200000 : 12000);
const rate = (r: Partial<ClientRate>): ClientRate => ({ id: `r${Math.random()}`, clientId: 'ACME', mode: 'any', basis: 'markup', value: 10, ccy: 'INR', validFrom: now - 100 * D, ...r });

// 1. each way of charging
const plus = revenueFor(s1, [rate({})], cost)!;
ok('cost plus 10% on both legs', plus.complete && near(plus.inr, 212000 * 1.1), `₹${plus.inr.toFixed(0)}`);
const fee = revenueFor(s1, [rate({ basis: 'perShipment', value: 5000 })], cost)!;
ok('a flat fee per shipment can be the whole arrangement', fee.complete && near(fee.inr, 5000) && fee.lines.length === 1);
const both = revenueFor(s1, [rate({}), rate({ basis: 'perShipment', value: 5000 })], cost)!;
ok('fee and cost-plus add together', near(both.inr, 212000 * 1.1 + 5000));
const mixed = revenueFor(s1, [rate({ mode: 'ocean', basis: 'perTeu', value: 60000 }), rate({ mode: 'road', basis: 'perKm', value: 80 })], cost)!;
ok('per TEU on the ocean leg, per km on the road leg', mixed.complete && near(mixed.inr, 2 * 60000 + 80 * distanceKm('INNSA', 'BHW')), mixed.lines.map((l) => l.how).join(' | '));
const kg = revenueFor(s1, [rate({ basis: 'perKg', value: 2, ccy: 'INR' })], cost)!;
ok('per kg applies to every leg it covers', near(kg.inr, 2 * 8000 * 2));
const own = revenueFor(s1, [rate({ value: 10 }), rate({ mode: 'road', value: 25 })], cost)!;
ok('a mode\'s own rate is used before the general one', near(own.inr, 200000 * 1.1 + 12000 * 1.25));
const later = revenueFor(s1, [rate({ value: 10 }), rate({ value: 50, validFrom: now - 1 * D })], cost)!;
ok('a rate added after delivery does not reprice the shipment', near(later.inr, 212000 * 1.1));
const newer = revenueFor(s1, [rate({ value: 10 }), rate({ value: 15, validFrom: now - 10 * D })], cost)!;
ok('the latest rate already valid at delivery wins', near(newer.inr, 212000 * 1.15));

// 2. what cannot be priced is said, not guessed
const oceanOnly = revenueFor(s1, [rate({ mode: 'ocean', value: 10 })], cost)!;
ok('a leg with no rate leaves the shipment not priced', !oceanOnly.complete && oceanOnly.missing.length === 1 && oceanOnly.missing[0].includes('Leg 2'), oceanOnly.missing.join('; '));
const noCost = revenueFor(s1, [rate({})], (seq) => (seq === 1 ? 200000 : null))!;
ok('cost-plus with no carrier cost is not priced', !noCost.complete && noCost.missing[0].includes('no carrier rate'));
ok('a client with no rates has no revenue', revenueFor(s1, [rate({ clientId: 'OTHER' })], cost) === null);

// 3. invoices
const row = (s: ShipmentState, rates: ClientRate[], invoiceId?: string): BillRow => {
  const revenue = revenueFor(s, rates, cost);
  const revenueInr = revenue?.complete ? revenue.inr : null;
  return { s, revenue, revenueInr, costInr: 212000, marginInr: revenueInr != null ? revenueInr - 212000 : null, invoiceId };
};
const rates = [rate({})];
const s2 = mkShip('S2', 'ACME', now - 10 * D), s3 = mkShip('S3', 'ACME', now - 50 * D), s4 = mkShip('S4', 'OTHER', now - 2 * D);
const rows = [row(s1, rates), row(s2, rates), row(s3, rates), row(s4, rates), row(mkShip('S5', 'ACME', now - 4 * D), [rate({ mode: 'ocean' })]), row(mkShip('S6', 'ACME', now - 5 * D), rates, 'CIOLD')];
const inv = draftInvoice(rows, 'ACME', now - 30 * D, now, 18, 1, 'CI1')!;
ok('an invoice takes the client\'s priced, unbilled shipments delivered in the period', inv.lines.map((l) => l.shipmentId).join() === 'S2,S1', `${inv.number}: ${inv.lines.length} lines`);
ok('GST is a separate line and the total adds up', near(inv.subtotalInr, 2 * 233200) && near(inv.gstInr, inv.subtotalInr * 0.18) && near(inv.totalInr, inv.subtotalInr + inv.gstInr), `subtotal ${inv.subtotalInr}, GST ${inv.gstInr}, total ${inv.totalInr}`);
ok('each line says how its amount was arrived at', inv.lines.every((l) => l.how.includes('plus 10%')));
ok('nothing to invoice returns nothing', draftInvoice(rows, 'ACME', now - 400 * D, now - 300 * D, 18, 1, 'x') === null);

const ev: KernelEvent[] = [
  { ...base('e1', now), type: 'CLIENT_RATE_SET', rate: rates[0] } as KernelEvent,
  { ...base('e2', now + 1), type: 'CLIENT_INVOICE_DRAFTED', invoice: inv } as KernelEvent,
];
let p = projectBilling(ev);
ok('a drafted invoice is a draft until a person decides', p.invoices[0].status === 'draft' && p.billed.get('S1') === 'CI1' && p.rates.length === 1);
p = projectBilling([...ev, { ...base('e3', now + 2, 'u2'), type: 'CLIENT_INVOICE_DECIDED', invoiceId: 'CI1', decision: 'approved' } as KernelEvent]);
ok('approval records who approved', p.invoices[0].status === 'approved' && p.invoices[0].decidedBy === 'u2' && p.billed.has('S2'));
ok('its shipments cannot be invoiced twice', draftInvoice(rows.map((r) => ({ ...r, invoiceId: p.billed.get(r.s.id) ?? r.invoiceId })), 'ACME', now - 30 * D, now, 18, 2, 'CI2') === null);
p = projectBilling([...ev, { ...base('e3', now + 2), type: 'CLIENT_INVOICE_DECIDED', invoiceId: 'CI1', decision: 'approved' } as KernelEvent, { ...base('e4', now + 3), type: 'CLIENT_INVOICE_DECIDED', invoiceId: 'CI1', decision: 'void' } as KernelEvent]);
ok('voiding frees its shipments to be invoiced again', p.invoices[0].status === 'void' && !p.billed.has('S1'));
p = projectBilling([...ev, { ...base('e5', now + 4), type: 'CLIENT_RATE_SET', rate: rates[0], removed: true } as KernelEvent]);
ok('a removed rate is gone', p.rates.length === 0);

// 4. margin in the metrics catalogue
const mrow = (rev: number | null, c: number | null, client = 'A'): Row => ({ s: { plan: { clientId: client } } as ShipmentState, id: `${Math.random()}`, onTime: true, delayH: 0, costInr: c, revenueInr: rev, kg: 100, co2Kg: 1, tkm: 1, exceptions: 0, mode: 'road', carrier: 'c', deliveredAt: now });
const mr = [mrow(110, 100), mrow(230, 200), mrow(500, null), mrow(null, 50)];
ok('margin counts only shipments with both a revenue and a cost', MEASURE.margin.calc(mr).value === 40 && MEASURE.margin.calc(mr).n === 2 && MEASURE.revenue.calc(mr).value === 840 && near(MEASURE.marginPct.calc(mr).value! * 100, (40 / 340) * 100));
const ex = explain(MEASURE.marginPct, [mrow(110, 100, 'A'), mrow(105, 100, 'B')], [mrow(110, 100, 'A'), mrow(120, 100, 'B')], DIMENSION.client)!;
ok('a fall in margin rate is traced to the client whose margin fell', ex.drivers[0].key === 'B' && Math.abs(ex.drivers.reduce((a, d) => a + d.total, 0) - ex.delta) < 1e-12 && ex.delta < 0);
const sample = sampleClientRates(['K', 'A', 'N', 'V'], now);
ok('sample rates give every sample client a general rate', ['K', 'A', 'N', 'V'].every((c) => sample.some((r) => r.clientId === c && r.mode === 'any' && r.basis === 'markup')));

console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
