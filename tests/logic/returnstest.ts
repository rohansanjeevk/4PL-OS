// Returns (#131): a return linked to its shipment, its steps in order with SLAs, the estimated cost apart from the
// agreed charge, return lines on the client invoice, return rates with ranges, and the sandbox sample.
import { ok, done } from './_ok';
import { projectGoodsReturns, requestErrors, suggestSite, costEstimate, chargeFor, invoiceLines, returnRates, returnSla, sampleReturns, transitDays, RETURN_SLA_DAYS, RETURN_COST, returnLineId, type ReturnEvent, type ReturnRequest } from '../../src/kernel/returns';
import { draftInvoice, projectBilling } from '../../src/kernel/billing';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';
import { allows } from '../../src/kernel/roles';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const D = 864e5;
const now = Date.UTC(2026, 11, 17, 6);
let seq = 0;
const ev = (e: ReturnEvent, actor = 'u1', at = now): KernelEvent => ({ ...e, id: `e${++seq}`, aggregateId: '_ret', shipmentId: '_ret', occurredAt: at, recordedAt: at, source: 'manual', actor }) as unknown as KernelEvent;
const ship = (id: string, client: string, deliveredAt: number | undefined, lines = [{ sku: 'PUMP-1', description: 'Pump', qty: 10, needBy: 0 }], from = 'BHW', to = 'GGN') =>
  ({ id, plan: { ref: `R-${id}`, clientId: client, origin: from, destination: to, pieces: 10, weightKg: 500, lines }, actualDelivery: deliveredAt, legs: [] }) as unknown as ShipmentState;

const s1 = ship('S1', 'AUR', now - 20 * D);
const req: ReturnRequest = { id: 'R1', shipmentId: 'S1', clientId: 'AUR', reason: 'faulty', lines: [{ sku: 'PUMP-1', description: 'Pump', qty: 3 }], from: 'GGN', to: 'BHW', requestedAt: now - 15 * D };

// 1. requests
ok('a sound request passes', requestErrors(req, s1, []).length === 0);
ok('only a delivered shipment can have a return', requestErrors(req, ship('S1', 'AUR', undefined), []).some((x) => x.includes('delivered')));
ok('the client must be the shipment\'s', requestErrors({ ...req, clientId: 'NWA' }, s1, []).length > 0);
ok('an item not on the shipment is refused', requestErrors({ ...req, lines: [{ sku: 'X', description: 'x', qty: 1 }] }, s1, []).some((x) => x.includes('not on this shipment')));
ok('more than was shipped is refused', requestErrors({ ...req, lines: [{ sku: 'PUMP-1', description: 'Pump', qty: 11 }] }, s1, []).length > 0);
ok('a half quantity is refused', requestErrors({ ...req, lines: [{ sku: 'PUMP-1', description: 'Pump', qty: 1.5 }] }, s1, []).length > 0);
const st0 = projectGoodsReturns([ev({ type: 'RETURN_REQUESTED', ret: { ...req, id: 'R0', lines: [{ sku: 'PUMP-1', description: 'Pump', qty: 8 }] } })], now);
ok('what earlier returns took back counts', requestErrors(req, s1, st0.returns).some((x) => x.includes('At most 2')));
ok('the return site must differ from the pickup', requestErrors({ ...req, to: 'GGN' }, s1, []).length > 0);
ok('the suggested site is another DC or plant in the country', ['BHW', 'BLR', 'PNQ', 'CHN'].includes(suggestSite('GGN')!), String(suggestSite('GGN')));
ok('a site abroad is in the same country', suggestSite('DUS') === 'DEHAM' || suggestSite('DUS') === 'FRA');

// 2. steps in order, with SLAs
const t0 = req.requestedAt;
const transit = transitDays('GGN', 'BHW');
const evs: KernelEvent[] = [
  ev({ type: 'RETURN_REQUESTED', ret: req }, 'u2', t0),
  ev({ type: 'RETURN_PICKED_UP', returnId: 'R1', at: t0 + D }), // before it was authorised: ignored
  ev({ type: 'RETURN_DECIDED', returnId: 'R1', decision: 'authorised', rma: 'RMA-1', at: t0 + 1 * D }, 'admin1'),
  ev({ type: 'RETURN_PICKED_UP', returnId: 'R1', at: t0 + 3 * D }),
  ev({ type: 'RETURN_RECEIVED', returnId: 'R1', at: t0 + (3 + transit + 2) * D }), // late
  ev({ type: 'RETURN_INSPECTED', returnId: 'R1', at: t0 + (5 + transit + 1) * D, results: [{ sku: 'PUMP-1', qty: 2, condition: 'repairable' }] }), // wrong total: ignored
  ev({ type: 'RETURN_INSPECTED', returnId: 'R1', at: t0 + (5 + transit + 1) * D, results: [{ sku: 'PUMP-1', qty: 2, condition: 'repairable' }, { sku: 'PUMP-1', qty: 1, condition: 'beyond repair' }] }),
];
let st = projectGoodsReturns(evs, now);
let r = st.returns[0];
ok('a pickup before authorisation is ignored', r.steps.find((s) => s.step === 'pick up')!.at === t0 + 3 * D);
ok('the return is linked to its shipment and carries its RMA', r.shipmentId === 'S1' && r.rma === 'RMA-1' && r.decidedBy === 'admin1');
ok('an inspection that does not account for every unit is ignored', r.results!.length === 2);
ok('the status follows the last step done', r.status === 'inspected' && r.next === 'dispose');
ok('authorising is due 2 days after the request', r.steps[0].due === t0 + RETURN_SLA_DAYS.authorise * D && !r.steps[0].late);
ok('the trip back is due by the road distance', r.steps[2].due === t0 + (3 + transit) * D);
ok('a step done after its due time is late', r.steps[2].late && !r.steps[1].late);
ok('the open step past its due time is overdue', r.steps[4].overdue && r.steps[4].at === null);
ok('authorising and the rate are for admins only', allows('admin', 'RETURN_DECIDED') && !allows('contributor', 'RETURN_DECIDED') && !allows('contributor', 'RETURN_RATE_SET') && allows('contributor', 'RETURN_REQUESTED'));
const refused = projectGoodsReturns([ev({ type: 'RETURN_REQUESTED', ret: { ...req, id: 'R9' } }), ev({ type: 'RETURN_DECIDED', returnId: 'R9', decision: 'refused', reason: 'Outside the window' }), ev({ type: 'RETURN_PICKED_UP', returnId: 'R9', at: now })], now).returns[0];
ok('a refused return stops there', refused.status === 'refused' && refused.next === null && refused.steps.length === 1 && refused.refusedWhy === 'Outside the window');

// 3. cost and charge, kept apart
const disposedAt = t0 + (5 + transit + 2) * D;
evs.push(ev({ type: 'RETURN_DISPOSED', returnId: 'R1', at: disposedAt, lines: [{ sku: 'PUMP-1', qty: 2, disposition: 'repair' }, { sku: 'PUMP-1', qty: 1, disposition: 'scrap' }] }));
st = projectGoodsReturns(evs, now);
r = st.returns[0];
ok('disposed is the end', r.status === 'disposed' && r.next === null && !r.steps.some((s) => s.overdue));
const c = costEstimate(r);
ok('the trip back is per km with a minimum', Math.abs(c.tripInr - Math.max(RETURN_COST.minTrip, c.km * RETURN_COST.perKm)) <= RETURN_COST.perKm && c.km > 1000);
ok('handling counts inspection and each disposition', c.handlingInr === 3 * 150 + 2 * 900 + 120);
ok('no rate, no charge', chargeFor(r, st.rates) === null);
evs.push(ev({ type: 'RETURN_RATE_SET', rate: { clientId: 'AUR', perReturnInr: 1500, perUnitInr: { restock: 100, repair: 1300, scrap: 250 }, validFrom: now - 100 * D } }, 'admin1'));
evs.push(ev({ type: 'RETURN_RATE_SET', rate: { clientId: 'AUR', perReturnInr: 9999, perUnitInr: { restock: 1, repair: 1, scrap: 1 }, validFrom: now - D } }, 'admin1'));
st = projectGoodsReturns(evs, now);
r = st.returns[0];
const ch = chargeFor(r, st.rates)!;
ok('the charge uses the rate in force when it was disposed of', ch.inr === 1500 + 2 * 1300 + 250, String(ch.inr));
ok('the charge says how it was reached', ch.how.includes('RMA-1') && ch.how.includes('2 repair'));
ok('a return not yet disposed of is not charged', chargeFor({ ...r, status: 'inspected' }, st.rates) === null);

// 4. on the client invoice, once
const lines = invoiceLines(st, 'AUR', now - 30 * D, now, new Map(), (sid) => `R-${sid}`);
ok('a disposed return becomes an invoice line', lines.length === 1 && lines[0].shipmentId === returnLineId('R1') && lines[0].amountInr === ch.inr && lines[0].ref === 'R-S1 return');
ok('another client\'s invoice has none', invoiceLines(st, 'NWA', now - 30 * D, now, new Map(), (x) => x).length === 0);
ok('outside the period, none', invoiceLines(st, 'AUR', now - 2 * D, now, new Map(), (x) => x).length === 0);
const inv = draftInvoice([], 'AUR', now - 30 * D, now, 18, 1, 'CI1', lines)!;
ok('an invoice can hold return lines alone', inv.lines.length === 1 && inv.subtotalInr === ch.inr && inv.gstInr === Math.round(ch.inr * 18) / 100);
const bill = projectBilling([{ id: 'b1', aggregateId: '_billing', shipmentId: '_billing', occurredAt: now, recordedAt: now, source: 'manual', actor: 'u1', type: 'CLIENT_INVOICE_DRAFTED', invoice: inv } as unknown as KernelEvent]);
ok('once billed it is not billed again', invoiceLines(st, 'AUR', now - 30 * D, now, bill.billed, (x) => x).length === 0);

// 5. return rates and SLA
const ships = [s1, ship('S2', 'AUR', now - 10 * D), ship('S3', 'AUR', now - 12 * D), ship('S4', 'NWA', now - 5 * D, undefined, 'BHW', 'BLR'), ship('S5', 'AUR', now - 200 * D)];
const rates = returnRates(ships, st, now - 60 * D, now);
ok('the share of shipments with a return', rates.all.n === 4 && rates.all.k === 1 && rates.all.lo < 0.25 && rates.all.hi > 0.25);
ok('by client', rates.byClient.find((x) => x.key === 'AUR')!.k === 1 && rates.byClient.find((x) => x.key === 'AUR')!.n === 3);
ok('by lane', rates.byLane[0].key === 'BHW|GGN' && rates.byLane[0].k === 1);
ok('by item: units back over units delivered', rates.byItem[0].k === 3 && rates.byItem[0].n === 40 && Math.abs(rates.byItem[0].rate - 0.075) < 1e-9);
ok('a refused return does not count', returnRates([s1], projectGoodsReturns([ev({ type: 'RETURN_REQUESTED', ret: req }), ev({ type: 'RETURN_DECIDED', returnId: 'R1', decision: 'refused' })], now), now - 60 * D, now).all.k === 0);
const sla = returnSla(st, now - 60 * D, now);
ok('a return with a late step is not on time', sla.closed === 1 && sla.onTime === 0 && sla.lateBy.get('receive') === 1);
ok('the median days come with no range under 6 returns', sla.medianDays !== null && Math.abs(sla.medianDays - (disposedAt - t0) / D) < 1e-9 && sla.daysRange === null);

// 6. the sandbox sample
const many: ShipmentState[] = [];
for (let i = 0; i < 300; i++) many.push(ship(`X${String(i).padStart(3, '0')}`, ['AUR', 'NWA', 'KES', 'VEL'][i % 4], now - (2 + (i % 70)) * D, [{ sku: `SKU-${i % 7}`, description: `Item ${i % 7}`, qty: 20 + (i % 30), needBy: 0 }], 'BHW', ['GGN', 'BLR', 'DUS', 'NWK'][i % 4]));
const sm = sampleReturns(many, now);
ok('every sample event says sample', sm.every((x) => x.e.sample === true));
const sst = projectGoodsReturns(sm.map((x) => ev(x.e, 'system', now)), now);
ok('about one shipment in twelve has a return', sst.returns.length > 10 && sst.returns.length < 60, String(sst.returns.length));
ok('sample returns pass the request checks', sst.returns.every((x) => requestErrors(x, many.find((s) => s.id === x.shipmentId), []).length === 0));
ok('samples reach the end, some with a late step', sst.returns.some((x) => x.status === 'disposed') && sst.returns.some((x) => x.status !== 'disposed') && sst.returns.some((x) => x.steps.some((s) => s.late)));
ok('nothing in the sample happens after now', sm.every((x) => x.at <= now));
ok('each client gets a sample rate', sst.rates.length === 4);
ok('the sample is the same each time', JSON.stringify(sampleReturns(many, now)) === JSON.stringify(sm));
ok('the projection marks sample data', sst.hasSample && !st.hasSample);

// 7. one definition per figure
for (const k of ['returnRate', 'returnSla', 'returnCost', 'returnCharge']) ok(`${k} is defined in metrics.ts`, !!OTHER_DEFINITIONS[k]?.definition);
ok('the cost definition says it is estimated and internal', /estimated/i.test(OTHER_DEFINITIONS.returnCost.definition) && OTHER_DEFINITIONS.returnCost.definition.includes('Internal'));

done();
