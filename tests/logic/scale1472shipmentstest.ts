// #1472 Shipments idle: the page’s own rows sort in a few ms at 10,000 shipments; the shared idle
// cost is the radar re-sensing every couple of minutes, where ObsIndex rebuilt every shipment’s
// slots (~200 ms offline at 10,000) although the shipment objects had not changed. Slots are now
// cached per shipment object, checked against every event, leg and milestone object they were
// built from, and copies go into each index. The radar hash below was captured from the old code
// on this seeded log (2,000 shipments, 180 days, seed 1472), so the figures must not move.
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { papersFor } from '../../src/kernel/practicepapers';
import { project } from '../../src/kernel/projector';
import { ObsIndex, computeRadar, kindOf } from '../../src/kernel/radar';
import type { KernelEvent } from '../../src/kernel/types';

const H = 36e5;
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
const ships = project(events, now);
const ixHash = (ix: ObsIndex) => hash([...ix.byKey.entries()].map(([k, a]) => k + ':' + a.map((s) => `${s.due},${s.party},${s.readyAt},${s.gapAt},` + s.obs.map((o) => `${o.t}/${o.until}/${o.added}/${o.est}`).join(';')).join('|')).join('\n'));
const first = new ObsIndex(ships.values());
const radar = computeRadar(first, [...ships.values()], now);
ok('radar figures unchanged', hash(JSON.stringify(radar)) === 'b6d82d35', hash(JSON.stringify(radar)));
const second = new ObsIndex(ships.values());
ok('a second index over the same shipments is identical', ixHash(second) === ixHash(first) && second.journeys === 2000 && [...second.parties].sort().join() === [...first.parties].sort().join());
// copies go into each index: changing a slot in one must not reach the cache or the next index
const someKey = [...first.byKey.keys()][0];
first.byKey.get(someKey)![0].due += 999 * H;
first.byKey.get(someKey)![0].obs.length = 0;
ok('changing a slot in one index leaves the next index untouched', ixHash(new ObsIndex(ships.values())) === ixHash(second));

// Cache invalidation on one shipment with reported slots.
const ship = [...ships.values()].find((s) => [...new ObsIndex([s]).byKey.values()].some((a) => a.some((sl) => sl.obs.length > 0)))!;
const base = ixHash(new ObsIndex([ship]));
ok('the cached index matches the first build', ixHash(new ObsIndex([ship])) === base);
// the log grows: a later report of the same step moves the observation
const kdSteps = new Set(ship.legs.flatMap((l) => l.milestones.map((m, i) => kindOf(l.mode, m.code, i === l.milestones.length - 1) ? `${l.seq}|${m.code}` : '').filter(Boolean)));
const actAt = ship.events.findIndex((e) => e.type === 'MILESTONE' && e.classifier === 'ACT' && kdSteps.has(`${e.legSeq}|${e.code}`));
const act = ship.events[actAt] as Extract<KernelEvent, { type: 'MILESTONE' }>;
ship.events.push({ ...act, id: act.id + '-again', recordedAt: act.recordedAt + H });
ok('an event written after the last look rebuilds the slots', ixHash(new ObsIndex([ship])) !== base);
ship.events.pop();
ok('and removing it returns to the cached figures', ixHash(new ObsIndex([ship])) === base);
// a same-length log of different events must not read the earlier slots
ship.events[actAt] = { ...act, recordedAt: act.recordedAt + 2 * H };
ok('a same-length divergent log rebuilds the slots', ixHash(new ObsIndex([ship])) !== base);
ship.events[actAt] = act;
// a replaced milestone object (a refold) rebuilds, even at the same length
const leg = ship.legs.find((l) => l.milestones.some((m, i) => kindOf(l.mode, m.code, i === l.milestones.length - 1)))!;
const mi = leg.milestones.findIndex((m, i) => kindOf(leg.mode, m.code, i === leg.milestones.length - 1));
const milestone = leg.milestones[mi];
leg.milestones[mi] = { ...milestone, plannedAt: milestone.plannedAt + H };
ok('a replaced milestone rebuilds the slots', ixHash(new ObsIndex([ship])) !== base);
leg.milestones[mi] = milestone;
ok('the original shipment reads its original slots again', ixHash(new ObsIndex([ship])) === base);
done();
