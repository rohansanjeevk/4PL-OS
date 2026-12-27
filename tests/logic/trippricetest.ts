// A trip with several stops is asked for at its own km (#1478): the plan's price, the ask, the load's cost and the freight audit's
// expected freight are one figure, and a direct load is priced as before.
import { ok, done } from './_ok';
import { buildBook, legInr } from '../../src/kernel/oneplan';
import { practiceBook, practiceLanes, practiceStores } from '../../src/kernel/oneplanpractice';
import { loadCost, nextToTender, projectOrders, quote, rankLeg, scorecards, tenderEvent, type LoadState } from '../../src/kernel/orders';
import { applyLanes, lanesFor } from '../../src/kernel/lanes';
import { applyReference } from '../../src/kernel/ref';
import { distanceKm } from '../../src/kernel/sim';
import { TRIP_TRUCKS } from '../../src/kernel/triptrucks';
import type { KernelEvent } from '../../src/kernel/types';

const NOW = Date.UTC(2026, 11, 21, 4);
const stores = practiceStores(NOW);
applyReference({ clients: [], parties: [], locations: stores.locations, lanes: [] }, true);
applyLanes([...practiceLanes(), ...stores.lanes], true);
const cards = scorecards([], []);
let trips = 0,
  same = 0,
  more = 0,
  direct = 0,
  directSame = 0;
for (let s = 1; s <= 6; s++) {
  const p = practiceBook(40, NOW, s, { stockoutInr: 4000 });
  const { book: b } = buildBook({ orders: p.orders, now: NOW, cards, lateness: p.lateness, model: null, allocations: p.allocations, runsOutAt: p.runsOutAt });
  for (const r of b.routes) if (r.legs[0].mode === 'road' && r.mode === 'road') for (const t of TRIP_TRUCKS) {
    const load = { id: 'L', ref: 'L', clientId: 'KES', orderIds: [], laneId: r.laneId, equipment: { mode: 'road' as const, type: t.type, count: 1, utilVol: 0, utilWt: 0, label: '' }, startAt: NOW, simulated: true, autopilot: false };
    const plain = rankLeg(load, 1, 2000, 9, cards);
    if (!r.trip) {
      direct++;
      if (plain.every((q) => Math.abs(q.rateInr - legInr(r, 0, q.partyId, t.type)) < 1)) directSame++;
      continue;
    }
    const asked = rankLeg({ ...load, trip: { km: r.km } }, 1, 2000, 9, cards);
    trips++;
    if (asked.every((q) => Math.abs(q.rateInr - legInr(r, 0, q.partyId, t.type)) < 1)) same++;
    if (asked.every((q) => q.rateInr >= plain.find((v) => v.partyId === q.partyId)!.rateInr) && r.km > distanceKm(r.legs[0].from, r.legs[0].to)) more++;
  }
}
ok('a trip is asked for at the price the plan gave it, with every carrier and truck', trips > 100 && same === trips, `${same} of ${trips}`);
ok('that is never less than the direct road to its last stop', more === trips, `${more} of ${trips}`);
ok('a direct load is priced as the plan prices it', direct > 20 && directSame === direct, `${directSame} of ${direct}`);
const leg = { mode: 'road' as const, from: 'BHW', to: 'GGN', transitH: 40 };
const eq = { mode: 'road' as const, type: '32 ft MXL (15 t)', count: 1, utilVol: 0, utilWt: 0, label: '' };
const base = quote('TCI', leg, eq, 1000, 5, '').rateInr;
ok('with the direct km given, the quote is the same as with none', quote('TCI', { ...leg, km: distanceKm('BHW', 'GGN') }, eq, 1000, 5, '').rateInr === base);
ok('twice the km costs twice as much', Math.abs(quote('TCI', { ...leg, km: 2 * distanceKm('BHW', 'GGN') }, eq, 1000, 5, '').rateInr - 2 * base) <= 1);

// through the log: approved as a trip, asked, accepted
const lane = lanesFor('BHW', 'GGN', 'KES').find((l) => l.legs.length === 1 && l.legs[0].mode === 'road')!;
const ev = (type: string, more2: object, i: number) => ({ id: `e${i}`, aggregateId: 'L1', shipmentId: 'L1', occurredAt: NOW + i, recordedAt: NOW + i, source: 'manual', actor: 'x', type, ...more2 }) as unknown as KernelEvent;
const order = { ...practiceBook(6, NOW, 1, {}).orders[0], id: 'O1', origin: 'BHW', destination: 'GGN' };
const km = Math.round(distanceKm('BHW', 'GGN') * 1.3);
const events = [
  ev('ORDER_CREATED', { aggregateId: 'O1', order }, 0),
  ev('LOAD_PLANNED', { load: { id: 'L1', ref: 'LD-1', clientId: order.clientId, orderIds: ['O1'], laneId: lane.id, equipment: eq, startAt: NOW + 864e5, simulated: true, autopilot: false } }, 1),
  ev('TRIP_APPROVED', { loadId: 'L1', origin: 'BHW', stops: [{ destination: 'GGN', orderIds: ['O1'] }], truck: eq.type, km }, 2),
];
const load = (es: KernelEvent[]): LoadState => projectOrders(es, new Map(), NOW + 100).loads.get('L1')!;
const l0 = load(events);
const best = nextToTender(l0, 1, cards)!;
const want = Math.round(quote(best.partyId, { ...leg, km }, eq, l0.weightKg, l0.volumeCbm, lane.id).rateInr);
const ask = tenderEvent(l0, 1, best, 'x') as unknown as { tender: { rateInr: number; id: string } };
ok('the ask in the log is the trip’s price', !!l0.trip && ask.tender.rateInr === want && want > quote(best.partyId, leg, eq, 1, 1, '').rateInr * 1.25, `${ask.tender.rateInr} ${want}`);
ok('and so is what the load is expected to cost', Math.round(loadCost(l0, cards)) === want);
done();
