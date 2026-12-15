// The process map: traces come from the event log, the graph and the variants account for every shipment,
// leaving the plan is counted against the right carrier, and the drawing never puts two steps in one place.
import { processMap, layout, trace, plannedPath, checkLegs, nodeName, delayLimitH } from '../../src/kernel/process';
import { buildRows } from '../../src/kernel/metrics';
import { project } from '../../src/kernel/projector';
import { deriveExceptions } from '../../src/kernel/rules';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import type { KernelEvent, ShipmentPlan } from '../../src/kernel/types';

let fails = 0;
const ok = (name: string, cond: boolean, extra = '') => {
  if (!cond) fails++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${extra ? ` | ${extra}` : ''}`);
};
const D = 864e5, H = 36e5, now = Date.UTC(2026, 11, 15, 10);
const none = () => ({ source: 'none', expected: [] }) as never;

// ---------- 1. constructed shipments with a known answer ----------
const t0 = now - 30 * D;
const base = (id: string) => ({ aggregateId: id, shipmentId: id, source: 'manual' as const, actor: 'u1' });
let seq = 0;
const plan = (client = 'KES'): ShipmentPlan => ({
  ref: '', clientId: client, origin: 'CNSHA', destination: 'BHW', incoterm: 'FOB', refs: {}, weightKg: 1000, pieces: 1,
  legs: [
    { seq: 1, mode: 'ocean', partyId: 'MAEU', from: 'CNSHA', to: 'INNSA', details: {}, milestones: [
      { code: 'RECEIVED', plannedAt: t0, locationId: 'CNSHA' },
      { code: 'DEPARTED', plannedAt: t0 + 2 * D, locationId: 'CNSHA' },
      { code: 'ARRIVED', plannedAt: t0 + 12 * D, locationId: 'INNSA' },
      { code: 'CUSTOMS_CLEARED', plannedAt: t0 + 14 * D, locationId: 'INNSA' },
      { code: 'AVAILABLE', plannedAt: t0 + 14.5 * D, locationId: 'INNSA' },
    ] },
    { seq: 2, mode: 'road', partyId: 'DLV', from: 'INNSA', to: 'BHW', details: {}, milestones: [
      { code: 'PICKED_UP', plannedAt: t0 + 15 * D, locationId: 'INNSA' },
      { code: 'DELIVERED', plannedAt: t0 + 15.5 * D, locationId: 'BHW' },
    ] },
  ],
});
type Opt = { skip?: string[]; lateH?: Partial<Record<string, number>>; est?: { code: string; leg: number; lateH: number; knownAt: number }[]; disruption?: boolean; docs?: boolean; pod?: boolean };
const events: KernelEvent[] = [];
const make = (o: Opt = {}) => {
  const id = `T${++seq}`;
  const p = plan();
  events.push({ ...base(id), id: `${id}:c`, type: 'SHIPMENT_CREATED', plan: p, occurredAt: t0 - D, recordedAt: t0 - D });
  for (const l of p.legs)
    for (const m of l.milestones) {
      if (o.skip?.includes(m.code)) continue;
      const at = m.plannedAt + (o.lateH?.[m.code] ?? 0) * H;
      events.push({ ...base(id), id: `${id}:${l.seq}:${m.code}`, type: 'MILESTONE', classifier: 'ACT', code: m.code, legSeq: l.seq, at, locationId: m.locationId, occurredAt: at, recordedAt: at, pod: m.code === 'DELIVERED' ? !o.pod : undefined });
    }
  for (const [i, e] of (o.est ?? []).entries()) {
    const m = p.legs[e.leg - 1].milestones.find((x) => x.code === e.code)!;
    events.push({ ...base(id), id: `${id}:est${i}`, type: 'MILESTONE', classifier: 'EST', code: m.code, legSeq: e.leg, at: m.plannedAt + e.lateH * H, locationId: m.locationId, occurredAt: e.knownAt, recordedAt: e.knownAt });
  }
  if (o.disruption) events.push({ ...base(id), id: `${id}:x`, type: 'DISRUPTION', kind: 'CUSTOMS_HOLD', legSeq: 1, hours: 48, note: '', occurredAt: t0 + 12.5 * D, recordedAt: t0 + 12.5 * D });
  if (o.docs) events.push({ ...base(id), id: `${id}:r`, type: 'EXC_RESOLVE', exceptionId: `${id}:x`, reason: 'DOCS_SUBMITTED', occurredAt: t0 + 13 * D, recordedAt: t0 + 13 * D });
  if (o.pod) events.push({ ...base(id), id: `${id}:pod`, type: 'POD_UPLOADED', legSeq: 2, occurredAt: t0 + 17 * D, recordedAt: t0 + 17 * D });
  return id;
};
const clean = [make(), make(), make(), make(), make(), make()];
const hold = [make({ disruption: true, docs: true, lateH: { CUSTOMS_CLEARED: 48, AVAILABLE: 48, PICKED_UP: 48, DELIVERED: 48 }, est: [{ code: 'CUSTOMS_CLEARED', leg: 1, lateH: 48, knownAt: t0 + 12.6 * D }] }), make({ disruption: true, docs: true, lateH: { CUSTOMS_CLEARED: 48, AVAILABLE: 48, PICKED_UP: 48, DELIVERED: 48 }, est: [{ code: 'CUSTOMS_CLEARED', leg: 1, lateH: 48, knownAt: t0 + 12.6 * D }] })];
const gap = make({ skip: ['DEPARTED'] });
const early = make({ lateH: { PICKED_UP: -20 } }); // truck timed before the container was available
// two revisions of the same step in a row, then an echo of a delay already known: one further delay, not three
const twice = make({ lateH: { ARRIVED: 60, CUSTOMS_CLEARED: 60, AVAILABLE: 60, PICKED_UP: 60, DELIVERED: 60 }, est: [{ code: 'ARRIVED', leg: 1, lateH: 30, knownAt: t0 + 3 * D }, { code: 'ARRIVED', leg: 1, lateH: 60, knownAt: t0 + 5 * D }, { code: 'CUSTOMS_CLEARED', leg: 1, lateH: 62, knownAt: t0 + 14 * D + 50 * H }] });
const small = make({ est: [{ code: 'ARRIVED', leg: 1, lateH: delayLimitH('ocean') - 1, knownAt: t0 + 3 * D }] }); // under the limit: not a delay
const late = make({ pod: true });
events.sort((a, b) => a.recordedAt - b.recordedAt);
const ships = project(events, now);
const rows = buildRows({ from: now - 60 * D, to: now }, ships.values(), [], none, new Map(), new Map());
ok('all constructed shipments are delivered and in view', rows.length === seq, `${rows.length} of ${seq}`);
const S = (id: string) => ships.get(id)!;
const names = (id: string) => trace(S(id)).map((x) => nodeName(x.node).label).join(' > ');
ok('a clean shipment traces exactly its planned path', trace(S(clean[0])).map((x) => x.node).join('>') === plannedPath(S(clean[0])).join('>'), names(clean[0]));
ok('a hold and the documents that answered it appear in the order they happened', /Arrived > Customs hold > Delay announced > Documents resubmitted > Customs cleared/.test(names(hold[0])), names(hold[0]));
ok('an unreported step is absent from the trace, not invented', !names(gap).includes('Departed') && checkLegs(S(gap))[0].missing.join() === 'DEPARTED');
ok('a step timed before the one ahead of it is flagged on its own leg', checkLegs(S(early))[1].outOfOrder.join() === 'PICKED_UP' && checkLegs(S(early))[0].outOfOrder.length === 0, names(early));
const tw = trace(S(twice)).filter((x) => x.kind === 'delay');
ok('a delay is counted when it is news, not each time it is repeated', tw.length === 1 && checkLegs(S(twice))[0].delays === 1, `${tw.length} delay step(s) from three revised times`);
ok('a revision inside the delay limit is not a delay', trace(S(small)).every((x) => x.kind !== 'delay') && checkLegs(S(small)).every((c) => !c.off));
ok('proof of delivery arriving later is a step after delivery', /Delivered > Proof of delivery$/.test(names(late)));

const m = processMap(rows);
const edge = (a: string, b: string) => m.edges.find((e) => nodeName(e.from).label === a && nodeName(e.to).label === b);
ok('the common path is the first variant, with its share', m.variants[0].asPlanned && m.variants[0].n === 7 && Math.abs(m.variants[0].share - 7 / seq) < 1e-12 && m.variants[0].note === 'as planned', `${m.variants[0].n} of ${seq}: clean shipments and the one with a small revision`);
ok('variant shares add up to all shipments', m.variants.reduce((a, v) => a + v.n, 0) === seq && Math.abs(m.variants.reduce((a, v) => a + v.share, 0) - 1) < 1e-9);
ok('every share carries a range that contains it', m.variants.every((v) => v.lo <= v.share && v.share <= v.hi && v.hi - v.lo > 0));
const hv = m.variants.find((v) => v.ids.includes(hold[0]))!;
ok('the two held shipments share one variant, described in words', hv.n === 2 && /customs hold/.test(hv.note) && /documents resubmitted/.test(hv.note) && /delay announced ahead of customs cleared/.test(hv.note), hv.note);
ok('its duration is first step to last step', Math.abs(hv.medianH - (15.5 * 24 + 48)) < 1e-6, `${hv.medianH} h`);
const pe = edge('Departed', 'Arrived')!;
ok('a planned step carries actual, planned and over-plan hours', pe.planned && pe.n === seq - 2 && pe.plannedH === 240 && Math.abs(pe.medianH - 240) < 1e-9 && Math.abs(pe.overH!) < 1e-9, `${pe.n} shipments, ${pe.medianH} h against ${pe.plannedH} h planned`);
const skip = edge('Received', 'Arrived')!;
ok('the skipped step shows as a path that is not in any plan', !!skip && !skip.planned && skip.n === 1 && skip.plannedH == null && skip.ids[0] === gap);
ok('a step can be selected to list its shipments', m.nodes.find((n) => n.label === 'Customs hold')!.ids.sort().join() === [...hold].sort().join());
ok('planned and unplanned steps are told apart', m.nodes.filter((n) => n.planned).length === 7 && m.nodes.filter((n) => !n.planned).every((n) => n.kind !== 'milestone'));
const car = (id: string) => m.carriers.find((c) => c.partyId === id)!;
ok('leaving the plan is counted on the leg where it happened', car('MAEU').legs === seq && car('MAEU').off === 4 && car('DLV').off === 1 && car('DLV').outOfOrder === 1 && car('MAEU').notReported === 1 && car('MAEU').delayed === 3 && car('MAEU').other === 2, `sea carrier ${car('MAEU').off} of ${car('MAEU').legs}, road carrier ${car('DLV').off} of ${car('DLV').legs}`);
ok('the carrier rate carries a range', car('MAEU').lo < car('MAEU').rate && car('MAEU').rate < car('MAEU').hi);
ok('shipments that followed the plan throughout are counted once', m.followed.n === 8 && Math.abs(m.followed.rate - 8 / seq) < 1e-12, `${m.followed.n} of ${seq} (late proof of delivery is not a departure from the planned steps)`);

// ---------- 2. the simulated book ----------
const sim: KernelEvent[] = [];
for (let i = 0; i < 400; i++) {
  const { id, plan: p, createdAt } = makePlan(i, 4321, now, 120);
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
const simShips = project(sim, now);
const simRows = buildRows({ from: now - 60 * D, to: now }, simShips.values(), deriveExceptions(simShips, sim, now), none, new Map(), new Map());
const t1 = Date.now();
const big = processMap(simRows);
const ms = Date.now() - t1;
console.log(`     ${simRows.length} simulated deliveries: ${big.nodes.length} steps, ${big.edges.length} connections, ${big.variants.length} variants, ${ms} ms`);
ok('every shipment is in exactly one variant', big.variants.reduce((a, v) => a + v.n, 0) === simRows.length && new Set(big.variants.flatMap((v) => v.ids)).size === simRows.length);
ok('every connection is backed by the shipments that took it', big.edges.every((e) => e.n === e.ids.length && e.n > 0 && e.times >= e.n && e.p25 <= e.medianH && e.medianH <= e.p75));
ok('time never runs backwards along a path', big.edges.every((e) => e.p25 >= 0));
const legs = simRows.reduce((a, r) => a + r.s.legs.length, 0);
ok('every leg is counted against exactly one carrier', big.carriers.reduce((a, c) => a + c.legs, 0) === legs, `${legs} legs across ${big.carriers.length} carriers`);
ok('no simulated leg starts before the one ahead of it has finished', big.carriers.every((c) => c.outOfOrder === 0));
ok('a sea leg that repeats a delay shows as a loop', big.loops.length > 0 && nodeName(big.loops[0].node).kind === 'delay', big.loops.map((l) => `${nodeName(l.node).label} (${nodeName(l.node).group}) ×${l.n}`).join('; '));
const L = layout(big);
const spots = [...L.pos.values()].map((p) => `${p.col},${p.lane}`);
ok('no two steps are drawn in the same place', new Set(spots).size === spots.length && L.pos.size === big.nodes.length, `${L.cols} columns by ${L.lanes} rows`);
ok('planned steps run left to right', big.plan.every(([a, b]) => L.pos.get(a)!.col < L.pos.get(b)!.col));
const top = new Set(big.edges.filter((e) => e.n >= simRows.length * 0.05).flatMap((e) => [e.from, e.to]));
const L2 = layout(big, top);
ok('hiding rare paths closes up the drawing without moving steps past each other', L2.pos.size === top.size && L2.cols <= L.cols && big.plan.filter(([a, b]) => top.has(a) && top.has(b)).every(([a, b]) => L2.pos.get(a)!.col < L2.pos.get(b)!.col));
ok('fast enough to redraw on every filter change', ms < 400, `${ms} ms`);
const empty = processMap([]);
ok('nothing delivered gives an empty map, not an error', empty.n === 0 && empty.nodes.length === 0 && layout(empty).cols === 0);

console.log(fails ? `\n${fails} FAILED` : '\nall passed');
if (fails) process.exit(1);
