// Consolidation finder: open orders on the same client, lane and week are offered as one load only when it
// is cheaper; nobody waits past their required date; each order is offered once; nothing is merged here.
import { ok, done } from './_ok';
import { findConsolidations, draftLoad, unitTripsKg, WINDOW_D } from '../../src/kernel/consolidate';
import { loadCost, projectOrders, sampleOrders, scorecards, type Order, type OrderState } from '../../src/kernel/orders';
import { laneDuration, lanesFor } from '../../src/kernel/lanes';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5, H = 36e5, now = Date.UTC(2026, 11, 15, 10);
const cards = scorecards([], []);
const ev = (o: Order, i: number): KernelEvent => ({ id: `e${i}`, aggregateId: o.id, shipmentId: o.id, type: 'ORDER_CREATED', order: o, occurredAt: now, recordedAt: now, source: 'manual', actor: 'u' }) as KernelEvent;
const project = (os: Order[], extra: KernelEvent[] = []) => projectOrders([...os.map(ev), ...extra], new Map(), now).orders;

// ---------- constructed ----------
const lane = lanesFor('BHW', 'GGN')[0].id;
const dur = laneDuration(lane);
const mk = (id: string, readyD: number, kg: number, slackH: number, client = 'KES'): OrderState => ({ id, ref: `PO-${id}`, clientId: client, origin: 'BHW', destination: 'GGN', readyAt: now + readyD * D, requiredAt: now + readyD * D + 2 * H + dur + slackH * H, incoterm: 'DAP', weightKg: kg, volumeCbm: kg / 220, lines: [{ sku: 'X', description: 'x', qty: 1, weightKg: kg, volumeCbm: kg / 220 }], createdAt: now, createdBy: 'u', source: 'manual', status: 'Open' });
const A = mk('A', 1, 3500, 96), B = mk('B', 2, 3000, 96), C = mk('C', 1, 1200, 2), Z = mk('Z', 2, 1600, 96, 'VEL'), F = mk('F', 1 + WINDOW_D + 1, 1400, 96);
const c1 = findConsolidations(project([A, B, C, Z, F]).values(), cards, now);
const g = c1.find((x) => x.members.some((m) => m.order.id === 'A'));
ok('two small loads on one lane and week are offered as one', !!g && g.members.map((m) => m.order.id).sort().join() === 'A,B', g?.members.map((m) => m.order.id).join());
ok('one truck instead of two saves money and CO2e', !!g && g.unitsSaved >= 1 && g.savingInr > 0 && g.co2SavedKg > 0, g ? `₹${Math.round(g.savingInr)}, ${Math.round(g.co2SavedKg)} kg` : '');
ok('the costs are the load planner\'s own', !!g && Math.abs(g.costTogether - loadCost(draftLoad([A, B], lane, now), cards)) < 1e-6 && Math.abs(g.costSeparately - loadCost(draftLoad([A], lane, now), cards) - loadCost(draftLoad([B], lane, now), cards)) < 1e-6);
ok('the order ready first waits for the last, and the wait is shown', !!g && Math.abs(g.members.find((m) => m.order.id === 'A')!.waitH - 24) < 1e-6 && Math.abs(g.members.find((m) => m.order.id === 'B')!.waitH) < 1e-6);
ok('an order the wait would make late is left out, and named', !!g && g.left.some((l) => l.order.id === 'C' && l.lateH > 0) && !g.members.some((m) => m.order.id === 'C'));
ok('nobody in a group misses a required date', c1.every((x) => x.members.every((m) => m.spareH >= 0)));
ok('another client\'s order is never mixed in', c1.every((x) => x.members.every((m) => m.order.clientId === x.clientId)) && !c1.some((x) => x.members.some((m) => m.order.id === 'Z')));
ok('orders more than a week apart are not grouped', !c1.some((x) => x.members.some((m) => m.order.id === 'F') && x.members.some((m) => m.order.id === 'A')));
// once planned, an order is no longer a candidate
const planned = project([A, B], [{ id: 'p', aggregateId: 'L1', shipmentId: 'L1', type: 'LOAD_PLANNED', load: { id: 'L1', ref: 'LD', clientId: 'KES', orderIds: ['A'], laneId: lane, equipment: draftLoad([A], lane, now).equipment, startAt: now + D, simulated: false, autopilot: false }, occurredAt: now, recordedAt: now, source: 'manual', actor: 'u' } as KernelEvent]);
ok('a planned order is not offered again', findConsolidations(planned.values(), cards, now).length === 0);
const air = draftLoad([A], lane, now).equipment;
const small = findConsolidations(project([mk('S1', 1, 1800, 96), mk('S2', 1, 1500, 96)]).values(), cards, now)[0];
ok('two small trucks into one bigger one can save money without saving CO2e, and says so', !!small && small.savingInr > 0 && small.co2SavedKg === 0, small ? `${small.separately.map((e) => e.label).join(' + ')} → ${small.together.label}` : '');
ok('air has no unit trips to save', unitTripsKg({ ...air, mode: 'air' }, lane) === 0);

// ---------- sample orders ----------
const sample = sampleOrders(80, now, 97531);
const os = project(sample);
const t0 = Date.now();
const c2 = findConsolidations(os.values(), cards, now);
const ms = Date.now() - t0;
console.log(`     80 sample orders: ${c2.length} groups, ₹${Math.round(c2.reduce((a, x) => a + x.savingInr, 0)).toLocaleString('en-IN')} saving, ${Math.round(c2.reduce((a, x) => a + x.co2SavedKg, 0))} kg CO2e, ${ms} ms`);
ok('sample orders yield groups', c2.length > 0);
const seen = c2.flatMap((x) => x.members.map((m) => m.order.id));
ok('each order is offered in one group at most', new Set(seen).size === seen.length);
ok('every group is cheaper together, with two or more orders on one lane', c2.every((x) => x.members.length >= 2 && x.savingInr > 0 && x.members.every((m) => m.order.origin === x.origin && m.order.destination === x.destination)));
ok('every group is ready within the window', c2.every((x) => Math.max(...x.members.map((m) => m.order.readyAt)) - Math.min(...x.members.map((m) => m.order.readyAt)) <= WINDOW_D * D));
ok('an order left out of one group is not also named while it travels in another', c2.every((x) => x.left.every((l) => !seen.includes(l.order.id))));
ok('weight adds up', c2.every((x) => Math.abs(x.weightKg - x.members.reduce((a, m) => a + m.order.weightKg, 0)) < 1e-6));
ok('biggest saving first', c2.every((x, i) => !i || c2[i - 1].savingInr >= x.savingInr));
ok('fast enough to recompute on every change', ms < 500, `${ms} ms`);
done();
