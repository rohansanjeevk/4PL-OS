// #1472: Exceptions idle long tasks at 10,000 shipments. deriveExceptions was ~19 ms offline
// there: the four sensor rules each rescanned every shipment’s events for its own limits (and
// its readings for excursions), and three milestone rules flattened every leg into fresh
// objects per pass. Own limits and excursions are now cached per shipment object, checked
// against its event list (client limits still looked up fresh), and the milestone rules count
// in place. Hash captured from the old code on this seeded log (2,000 shipments, seed 1472).
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { papersFor } from '../../src/kernel/practicepapers';
import { project } from '../../src/kernel/projector';
import { deriveExceptions } from '../../src/kernel/rules';
import { excursions, limitsOf, readingColumns, readingsId } from '../../src/kernel/sensors';
import type { KernelEvent } from '../../src/kernel/types';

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
const shipments = project(events, now);
const exc = deriveExceptions(shipments, events, now, Infinity, []);
ok('exceptions unchanged', hash(JSON.stringify(exc)) === 'e3400ea', hash(JSON.stringify(exc)));
ok('a second pass gives the same exceptions', hash(JSON.stringify(deriveExceptions(shipments, events, now, Infinity, []))) === 'e3400ea');

// cache behaviour on one shipment with its own limits and a warm spell
const MIN = 60_000;
const s = [...shipments.values()].find((x) => x.legs[0].milestones[0].act != null && x.actualDelivery)!;
const start = s.legs[0].milestones[0].act!;
const rows = Array.from({ length: 24 }, (_, i) => ({ deviceId: 'TRK-1', t: start + 2 * 36e5 + i * 5 * MIN, tempC: i >= 6 && i < 12 ? 10.5 : 5 }));
const c = readingColumns(rows)!;
s.events.push(
  { id: 'lim-1472', type: 'SENSOR_LIMITS_SET', aggregateId: s.id, shipmentId: s.id, occurredAt: start, recordedAt: start, source: 'manual', actor: 'ana', scope: 'shipment', key: s.id, limits: { tempMinC: 2, tempMaxC: 8 } } as KernelEvent,
  { id: readingsId(s.id, 'TRK-1', c), type: 'SENSOR_READINGS', aggregateId: s.id, shipmentId: s.id, occurredAt: c.t[c.t.length - 1], recordedAt: start + 1, source: 'sensor', actor: 'sensor:TRK-1', deviceId: 'TRK-1', provider: 'test', readings: c } as KernelEvent,
);
ok('own limits found after the event list grows', limitsOf(s)?.from === 'shipment' && limitsOf(s)?.limits.tempMaxC === 8);
const first = excursions(s, now);
ok('the warm spell is one excursion', first.length === 1 && first[0].metric === 'temp' && first[0].peak === 10.5, JSON.stringify(first));
first.length = 0; // a caller emptying its copy must not poison the cache
ok('a repeated ask gives the same excursion', excursions(s, now).length === 1);
s.events.push({ id: 'lim-1472-clear', type: 'SENSOR_LIMITS_SET', aggregateId: s.id, shipmentId: s.id, occurredAt: start + 2, recordedAt: start + 2, source: 'manual', actor: 'ana', scope: 'shipment', key: s.id, limits: null } as KernelEvent);
ok('clearing the own limits is seen at once', limitsOf(s)?.from !== 'shipment');
done();
