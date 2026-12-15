// Stock at risk: order lines travel with the shipment, a delay is read line by line against need-by dates,
// the twin's futures give a chance of missing each date, and order-line OTIF counts in full only where a
// receipt was recorded.
import { lastHeard, unconfirmed, arrivalOf, chanceAfter, lineOtif, lineViews, linesOf, ordersByShipment, receivedOf, stockAtRisk, type PlanLine } from '../../src/kernel/stock';
import { project } from '../../src/kernel/projector';
import { makePlan, creationEvent, dueEvents, script } from '../../src/kernel/sim';
import { fitSteps, runTwin } from '../../src/kernel/twin';
import { checkNewShipment } from '../../src/kernel/work';
import type { OrderState } from '../../src/kernel/orders';
import type { KernelEvent, ShipmentPlan, ShipmentState } from '../../src/kernel/types';

let fails = 0;
const ok = (name: string, cond: boolean, extra = '') => {
  if (!cond) fails++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${extra ? ` | ${extra}` : ''}`);
};
const D = 864e5, H = 36e5, now = Date.UTC(2026, 11, 15, 10);

// ---------- 1. one shipment, by hand ----------
const t0 = now - 3 * D;
const plan = (lines?: PlanLine[]): ShipmentPlan => ({
  ref: 'T-1', clientId: 'KES', origin: 'BHW', destination: 'GGN', incoterm: 'DAP', refs: {}, weightKg: 5000, pieces: 10, lines,
  legs: [{ seq: 1, mode: 'road', partyId: 'DLV', from: 'BHW', to: 'GGN', details: {}, milestones: [{ code: 'PICKED_UP', plannedAt: t0, locationId: 'BHW' }, { code: 'DELIVERED', plannedAt: t0 + 4 * D, locationId: 'GGN' }] }],
});
const eta = t0 + 4 * D;
const lines: PlanLine[] = [
  { sku: 'A', description: 'Fridges', qty: 100, needBy: eta + 2 * D, po: 'PO1' }, // plenty of slack
  { sku: 'B', description: 'Washers', qty: 50, needBy: eta + 2 * H, po: 'PO1' }, // inside the road delay limit
  { sku: 'C', description: 'Microwaves', qty: 30, needBy: eta - 6 * H, po: 'PO2', site: 'BHW' }, // already short at plan
];
const base = (id: string) => ({ aggregateId: id, shipmentId: id, source: 'manual' as const, actor: 'u1' });
const evs: KernelEvent[] = [
  { ...base('X'), id: 'X:c', type: 'SHIPMENT_CREATED', plan: plan(lines), occurredAt: t0 - D, recordedAt: t0 - D },
  { ...base('X'), id: 'X:p', type: 'MILESTONE', classifier: 'ACT', code: 'PICKED_UP', legSeq: 1, at: t0, locationId: 'BHW', occurredAt: t0, recordedAt: t0 },
];
const s0 = project(evs, now).get('X')!;
const v0 = lineViews(s0);
ok('every line on the shipment is read', v0.length === 3 && v0.every((l) => l.arrival.basis === 'eta'));
ok('a line with slack is covered, one inside the delay limit at risk, one needed before arrival short', v0.map((l) => l.state).join() === 'covered,at risk,short', v0.map((l) => `${l.sku} ${l.state}`).join('; '));
ok('a line names its own receiving site, otherwise the destination', v0[0].site === 'GGN' && v0[2].site === 'BHW');
ok('the gap is arrival minus need-by', Math.abs(v0[2].gapH - 6) < 1e-9 && Math.abs(v0[0].gapH + 48) < 1e-9);
// a revised ETA a day late turns the slack line at risk and the tight one short
const late: KernelEvent = { ...base('X'), id: 'X:e', type: 'MILESTONE', classifier: 'EST', code: 'DELIVERED', legSeq: 1, at: eta + 30 * H, locationId: 'GGN', occurredAt: t0 + D, recordedAt: t0 + D };
const s1 = project([...evs, late], now).get('X')!;
const v1 = lineViews(s1);
ok('a later predicted delivery moves the lines', v1.map((l) => l.state).join() === 'covered,short,short' && Math.abs(v1[1].gapH - 28) < 1e-6 && Math.abs(v1[0].gapH + 18) < 1e-6, `${v1.map((l) => `${l.sku} ${l.state} ${l.gapH.toFixed(0)} h`).join('; ')}`);

const quiet = lineViews(s1, undefined, undefined, eta + 5 * D);
ok('long overdue with nothing heard reads as a delivery to confirm', quiet.every((l) => l.state === 'unconfirmed') && lineViews(s1, undefined, undefined, now).every((l) => l.state !== 'unconfirmed'));
// with the twin: a forecast grid of delay at delivery
const grid = Array.from({ length: 21 }, (_, i) => -4 + i * 2); // -4 h to +36 h, evenly
ok('the chance of missing a date reads off the futures', Math.abs(chanceAfter(grid, eta, eta + 16 * H) - 0.5) < 1e-9 && chanceAfter(grid, eta, eta - 10 * H) === 1 && chanceAfter(grid, eta, eta + 40 * H) === 0);
let mono = true;
for (let h = -10; h < 40; h += 0.5) if (chanceAfter(grid, eta, eta + (h + 0.5) * H) > chanceAfter(grid, eta, eta + h * H)) mono = false;
ok('a later need-by date is never more likely to be missed', mono);
const fc = new Map([['X', grid]]);
const vt = lineViews(s1, fc);
ok('with the twin, arrival is the middle future and each line carries its chance', vt[0].arrival.basis === 'twin' && Math.abs(vt[0].arrival.at - (eta + 16 * H)) < 1 && vt.every((l) => l.chance != null), vt.map((l) => `${l.sku} ${l.state} ${Math.round(l.chance! * 100)}%`).join('; '));
ok('with the twin, short means more likely than not, at risk from a one-in-five chance', vt.map((l) => l.state).join() === 'covered,at risk,short' || vt.every((l) => (l.chance! >= 0.5 ? l.state === 'short' : l.chance! >= 0.2 ? l.state === 'at risk' : l.state === 'covered')));

// delivered late, and the receipt
const del: KernelEvent = { ...base('X'), id: 'X:d', type: 'MILESTONE', classifier: 'ACT', code: 'DELIVERED', legSeq: 1, at: eta + 10 * H, locationId: 'GGN', occurredAt: eta + 10 * H, recordedAt: eta + 10 * H };
const s2 = project([...evs, late, del], now).get('X')!;
const v2 = lineViews(s2, fc);
ok('once delivered, the delivery decides, not the forecast', v2.every((l) => l.arrival.basis === 'delivered') && v2.map((l) => l.state).join() === 'arrived on time,arrived late,arrived late');
ok('with no receipt recorded, in full is unknown, not assumed', v2.every((l) => l.received === null));
const rec1: KernelEvent = { ...base('X'), id: 'X:r1', type: 'LINES_RECEIVED', lines: [{ sku: 'A', po: 'PO1', qty: 90 }, { sku: 'B', po: 'PO1', qty: 50 }], occurredAt: eta + 12 * H, recordedAt: eta + 12 * H };
const rec2: KernelEvent = { ...base('X'), id: 'X:r2', type: 'LINES_RECEIVED', lines: [{ sku: 'A', po: 'PO1', qty: 100 }, { sku: 'B', po: 'PO1', qty: 50 }, { sku: 'C', po: 'PO2', qty: 25 }], occurredAt: eta + 20 * H, recordedAt: eta + 20 * H };
const s3 = project([...evs, late, del, rec1, rec2], now).get('X')!;
ok('a later count replaces an earlier one', receivedOf(s3)!.get('PO1|A')!.qty === 100 && lineViews(s3).map((l) => l.received).join() === '100,50,25');
const o3 = lineOtif({ from: 0, to: now + 10 * D }, [s3]);
ok('order-line OTIF: on time, in full, and both', o3.lines === 3 && o3.onTime.k === 1 && o3.recorded === 3 && o3.inFull.k === 2 && o3.otif.k === 1 && o3.shortUnits === 5, `on time ${o3.onTime.k}/3, in full ${o3.inFull.k}/3, OTIF ${o3.otif.k}/3, ${o3.shortUnits} units short`);
const o2 = lineOtif({ from: 0, to: now + 10 * D }, [s2]);
ok('without a receipt, OTIF rests on nothing and says so', o2.recorded === 0 && o2.otif.n === 0 && Number.isNaN(o2.otif.rate) && o2.onTime.n === 3);

// lines from orders, for shipments booked before lines were carried on the plan
const sNo = project([{ ...evs[0], plan: plan(undefined) }, evs[1]], now).get('X')!;
const order = { id: 'O1', ref: 'PO9', clientId: 'KES', origin: 'BHW', destination: 'GGN', readyAt: t0, requiredAt: eta + D, incoterm: 'DAP', weightKg: 1, volumeCbm: 1, lines: [{ sku: 'Z', description: 'Zed', qty: 7, weightKg: 1, volumeCbm: 1 }], createdAt: 0, createdBy: 'u', source: 'manual', status: 'In transit', shipmentId: 'X' } as OrderState;
const byShip = ordersByShipment(new Map([['O1', order]]));
ok('an order booked onto the shipment supplies its lines, needed by the order date', linesOf(sNo, byShip).length === 1 && linesOf(sNo, byShip)[0].needBy === eta + D && linesOf(sNo, byShip)[0].po === 'PO9');
ok('a shipment with no lines anywhere has none, and none are invented', linesOf(sNo).length === 0 && lineViews(sNo).length === 0);

// the registration form
const form = { clientId: 'KES', incoterm: 'DAP', pieces: 1, weightKg: 100, refs: {}, legs: [{ mode: 'road' as const, partyId: 'DLV', from: 'BHW', to: 'GGN', departAt: now + D, arriveAt: now + 2 * D }] };
ok('order lines on the form are checked', checkNewShipment({ ...form, lines: [{ sku: '', description: '', qty: 0, needBy: NaN }] }).length === 3 && checkNewShipment({ ...form, lines: [{ sku: 'A', description: '', qty: 3, needBy: now }] }).length === 0);

// ---------- 2. the simulated book ----------
const sim: KernelEvent[] = [];
for (let i = 0; i < 300; i++) {
  const { id, plan: p, createdAt } = makePlan(i, 777, now, i < 150 ? 60 : 0);
  const c = creationEvent(id, p, createdAt);
  sim.push(c);
  let st = project([c], now).get(id)!;
  const posted = new Set<string>();
  for (let pass = 0; pass < 3; pass++) {
    const due = dueEvents(st, posted, now);
    if (!due.length) break;
    for (const e of due) posted.add(e.id);
    sim.push(...due);
    st = project(sim.filter((e) => e.shipmentId === id), now).get(id)!;
  }
}
sim.sort((a, b) => a.recordedAt - b.recordedAt);
const ships = project(sim, now);
const all = [...ships.values()];
ok('every simulated shipment carries order lines', all.every((s) => (s.plan.lines?.length ?? 0) >= 1 && s.plan.lines!.every((l) => l.qty > 0 && l.po === s.plan.refs.PO)));
ok('need-by dates fall after planned delivery', all.every((s) => s.plan.lines!.every((l) => l.needBy > s.plannedEta)));
const p0 = makePlan(5, 777, now, 60).plan;
const without = script('Q', { ...p0, lines: undefined }, []);
const withL = script('Q', p0, []);
ok('adding lines changes nothing else about a simulated shipment', JSON.stringify(withL.filter((e) => e.type !== 'LINES_RECEIVED')) === JSON.stringify(without), `${without.length} events identical, plus ${withL.length - without.length} receipt`);
const delivered = all.filter((s) => s.actualDelivery);
const recN = delivered.filter((s) => receivedOf(s)).length;
console.log(`     ${all.length} shipments, ${delivered.length} delivered, ${recN} with a receipt so far`);
ok('a delivered simulated shipment gets a receipt once the count is in', recN > delivered.length * 0.7 && delivered.every((s) => !receivedOf(s) || s.events.some((e) => e.type === 'LINES_RECEIVED' && e.recordedAt >= s.actualDelivery!)));
const risk = stockAtRisk(ships.values(), now);
const open = all.filter((s) => !s.actualDelivery);
console.log(`     ${risk.open} open lines on ${risk.shipmentsWithLines} shipments; ${risk.lines.length} short or at risk at ${risk.sites.length} client sites`);
ok('every open line is counted once', risk.open === open.reduce((a, s) => a + s.plan.lines!.length, 0) && risk.shipmentsWithLines === open.length && risk.shipmentsWithout === 0);
ok('a shipment long overdue and silent is a delivery to confirm, not stock short', risk.unconfirmed.every((l) => { const x = ships.get(l.sid)!; return now - x.plannedEta > 3 * D && now - lastHeard(x) > 3 * D; }) && risk.lines.every((l) => !unconfirmed(ships.get(l.sid)!, now)), `${risk.unconfirmed.length} lines to confirm`);
ok('sites hold exactly the lines at risk', risk.sites.reduce((a, x) => a + x.lines.length, 0) === risk.lines.length && risk.sites.every((x) => x.short + x.atRisk === x.lines.length && x.units === x.lines.reduce((a, l) => a + l.qty, 0)));
ok('short lines come first', risk.lines.findIndex((l) => l.state !== 'short') === -1 || risk.lines.slice(risk.lines.findIndex((l) => l.state !== 'short')).every((l) => l.state !== 'short'));
ok('a client filter keeps only that client', stockAtRisk(ships.values(), now, undefined, undefined, 'KES').lines.every((l) => l.clientId === 'KES'));
const ot = lineOtif({ from: now - 90 * D, to: now }, ships.values());
console.log(`     order lines delivered: ${ot.lines}; on time ${(ot.onTime.rate * 100).toFixed(0)}% (${(ot.onTime.lo * 100).toFixed(0)} to ${(ot.onTime.hi * 100).toFixed(0)}%), OTIF ${(ot.otif.rate * 100).toFixed(0)}% on ${ot.recorded} recorded`);
ok('OTIF is never above on time or in full', ot.otif.k <= ot.inFull.k && ot.otif.k <= ot.onTime.k && ot.recorded <= ot.lines && ot.onTime.lo <= ot.onTime.rate && ot.onTime.rate <= ot.onTime.hi);

// with the twin's futures for the open book
const model = fitSteps(all, now);
const tw = runTwin(model, open, now, null, [], 300);
const fcast = new Map(tw.ships.map((x) => [x.sid, x.base.grid]));
ok('the twin gives every open shipment a 21-point forecast in order', tw.ships.length === open.length && tw.ships.every((x) => x.base.grid.length === 21 && x.base.grid.every((v, i, a) => !i || v >= a[i - 1])));
const rt = stockAtRisk(ships.values(), now, fcast);
ok('stock at risk works on the twin as well as the ETA', rt.basis === 'twin' && rt.open === risk.open && rt.unconfirmed.length === risk.unconfirmed.length && rt.lines.every((l) => l.arrival.basis === 'twin' && l.chance! >= 0.2), `${rt.lines.length} lines short or at risk on the twin against ${risk.lines.length} on the ETA`);
const someS = open.find((s) => fcast.has(s.id))!;
ok('the twin arrival is its middle future', Math.abs(arrivalOf(someS, fcast).at - (someS.plannedEta + fcast.get(someS.id)![10] * H)) < 1);

const s4 = all.find((s) => !s.actualDelivery && s.plan.lines!.length > 1)! as ShipmentState;
ok('all lines on a shipment share its arrival', new Set(lineViews(s4).map((l) => l.arrival.at)).size === 1);

console.log(fails ? `\n${fails} FAILED` : '\nall passed');
if (fails) process.exit(1);
