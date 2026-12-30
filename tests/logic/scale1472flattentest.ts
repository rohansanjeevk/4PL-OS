// #1472: the full log read — flatten() then project() over the whole log —
// profiled offline at 10,000 simulated shipments (seed 1472, 180 days,
// 105,332 events, fractional simulated times). flatten orders by the
// whole-millisecond part of each time in three 12-bit radix passes (the
// float64-bit order it replaces took four 16-bit passes and moved three
// arrays per pass), with events inside one whole millisecond ordered by
// exact time then id; the fold sizes its lists from the plan, walks legs
// and milestones written out where they are used, takes the milestone
// branch first, and settles leg status, the last acted milestone and the
// open count in one walk. The hashes below were captured from the old code
// on this seeded log (2,000 shipments), and the planted cases are checked
// against a plain dedup-and-comparator reference, divergent logs included.
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { papersFor } from '../../src/kernel/practicepapers';
import { flatten, project } from '../../src/kernel/projector';
import { eventKey } from '../../src/kernel/work';
import type { KernelEvent } from '../../src/kernel/types';
import type { RawDoc } from '../../src/kernel/store';

const now = Date.UTC(2026, 11, 28, 12);
const events: KernelEvent[] = [];
for (let i = 0; i < 2000; i++) {
  const { id, plan, createdAt } = makePlan(i, 1472, now, 180);
  const created = creationEvent(id, plan, createdAt);
  const fake = project([created], now).get(id)!;
  const due = dueEvents(fake, new Set(), now);
  events.push(created, ...due, ...papersFor(id, plan, due, createdAt, now));
}
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
};
const docs: RawDoc[] = [];
for (let i = 0; i < events.length; i += 2000) docs.push({ id: `bat_${i}`, data: { kind: 'batch', events: events.slice(i, i + 2000) } } as unknown as RawDoc);
const flat = flatten(docs);
ok('flatten order unchanged', hash(flat.map((e) => `${e.id}|${e.ws ?? ''}|${e.recordedAt}|${e.actor}`).join('\n')) === 'a69e86fc');
const ships = project(flat, now);
const shipHash = hash([...ships.values()].map((s) => [s.id, s.status, s.currentLeg, s.plannedEta, s.predictedEta, s.actualDelivery, s.driftH, s.lastEventAt, s.modes.join('+'), s.legs.map((l) => l.status + ':' + l.milestones.map((x) => `${x.act ?? ''}/${x.est ?? ''}/${x.pod ? 'p' : ''}`).join(',')).join(';')].join('|')).join('\n'));
ok('project figures unchanged', shipHash === '1490428d', shipHash);
ok('project order is first-meet order', [...ships.keys()].join() === [...new Set(flat.map((e) => e.shipmentId))].filter((id) => ships.has(id)).join());

// a plain reference: dedup by eventKey, last copy wins, then the comparator
const reference = (evs: KernelEvent[]) => {
  const seen = new Map<string, KernelEvent>();
  for (const e of evs) if (e?.id) seen.set(eventKey(e), e);
  return [...seen.values()].sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
};
const asDocs = (evs: KernelEvent[]): RawDoc[] => [{ id: 'plant', data: { kind: 'batch', events: evs } } as unknown as RawDoc];
const same = (evs: KernelEvent[]) => {
  const got = flatten(asDocs(evs));
  const want = reference(evs);
  return got.length === want.length && got.every((e, i) => e === want[i]);
};
const ev = (id: string, recordedAt: number, extra: Record<string, unknown> = {}) =>
  ({ id, type: 'NOTE_ADDED', actor: 'a', recordedAt, shipmentId: 's1', ...extra }) as unknown as KernelEvent;
const t = now - 86400000;
// fractional times inside one whole millisecond order by exact time, then id —
// not by id alone, and not by the order they arrived in
ok('fractional same-millisecond order', same([ev('a1', t + 0.9), ev('z9', t + 0.1), ev('m2', t + 0.5), ev('b2', t + 0.5)]));
ok('exact ties order by id', same([ev('z9', t), ev('a1', t), ev('m2', t)]));
// a live and a sandbox copy sharing an id and a millisecond both stay, in log order
ok('live and sandbox pair', same([ev('m2', t, { ws: 'live' }), ev('m2', t), ev('a1', t)]));
ok('duplicate id keeps the last copy', same([ev('a1', t, { actor: 'first' }), ev('z9', t + 1), ev('a1', t + 5, { actor: 'last' })]));
// spans wider than the three-pass range, and times before the epoch
ok('wide span over 2^36 ms', same([ev('c', t + 80000000000), ev('a', t), ev('b', t + 40000000000.5)]));
ok('wide span over 2^48 ms', same([ev('c', t + 400000000000000), ev('a', t), ev('b', t + 200000000000000.5)]));
ok('negative times', same([ev('c', -1.5), ev('a', -100000.25), ev('b', 0), ev('d', -1.75)]));
ok('one event, and none', same([ev('a', t + 0.5)]) && flatten([]).length === 0);
// a same-length divergent log and a shorter one read as themselves, never as the log before
const logA = [ev('a', t), ev('b', t + 1), ev('c', t + 2)];
const logB = [ev('x', t + 2), ev('y', t), ev('z', t + 1)];
ok('divergent same-length log', same(logA) && same(logB) && flatten(asDocs(logB)).map((e) => e.id).join('') === 'yzx');
ok('shorter log after a longer one', same(logA) && flatten(asDocs(logA.slice(0, 1))).map((e) => e.id).join('') === 'a');
// single-event docs and junk docs flatten as before
const mixed = [
  { id: 'd1', data: { kind: 'event', event: ev('b', t + 1) } },
  { id: 'd2', data: { kind: 'other' } },
  { id: 'd3', data: null },
  { id: 'd4', data: { kind: 'batch', events: [ev('a', t), null, { type: 'NOTE_ADDED' }] } },
] as unknown as RawDoc[];
ok('mixed docs', flatten(mixed).map((e) => e.id).join('') === 'ab');

// the fold on a divergent log: a withdrawn shipment leaves, a repeated leg
// seq and milestone code keep the last, an est older than the one in force
// does not replace it
const { id, plan, createdAt } = makePlan(7, 1472, now, 180);
const created = creationEvent(id, plan, createdAt);
const leg = plan.legs[0];
const ms = leg.milestones[0];
const foldLog = [
  created,
  ev('e1', createdAt + 3000, { type: 'MILESTONE', shipmentId: id, legSeq: leg.seq, code: ms.code, classifier: 'EST', at: ms.plannedAt + 5000, occurredAt: createdAt + 3000 }),
  ev('e2', createdAt + 2000, { type: 'MILESTONE', shipmentId: id, legSeq: leg.seq, code: ms.code, classifier: 'EST', at: ms.plannedAt + 9000, occurredAt: createdAt + 2000 }),
  ev('e3', createdAt + 4000, { type: 'MILESTONE', shipmentId: id, legSeq: 999, code: ms.code, classifier: 'ACT', at: ms.plannedAt, occurredAt: createdAt + 4000 }),
] as KernelEvent[];
const folded = project(foldLog, now).get(id)!;
ok('older est does not replace the est in force', folded.legs[0].milestones[0].est === ms.plannedAt + 5000, String(folded.legs[0].milestones[0].est));
ok('unknown leg is ignored', folded.legs[0].milestones[0].act == null);
const withdrawn = [...foldLog, ev('w', createdAt + 5000, { type: 'SHIPMENT_WITHDRAWN', shipmentId: id, occurredAt: createdAt + 5000 })];
ok('withdrawn shipment leaves the projection', !project(withdrawn, now).has(id));
ok('asOf before creation is empty', project(foldLog, now, createdAt - 1).size === 0);
done();
