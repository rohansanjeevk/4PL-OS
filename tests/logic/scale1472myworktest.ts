// #1472: My work's first open and idle long tasks at 10,000 shipments were
// shared projections, and the largest was flatten(): every docs change
// re-sorted the whole 105,332-event log with a comparator over event objects
// of many shapes. It now radix-sorts on recordedAt (exact for the
// non-negative finite times events carry; anything else keeps the old sort)
// and orders same-millisecond ties by id, as before. The hash below was
// captured from the old code on this seeded log (2,000 shipments, 180 days,
// seed 1472) with planted duplicates, ties and a live/sandbox pair sharing
// an id and a millisecond.
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { papersFor } from '../../src/kernel/practicepapers';
import { flatten, project } from '../../src/kernel/projector';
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
const t = now - 86400000;
const plant = [
  { id: 'z9', type: 'NOTE_ADDED', actor: 'a', recordedAt: t, shipmentId: 's1' },
  { id: 'a1', type: 'NOTE_ADDED', actor: 'a', recordedAt: t, shipmentId: 's1' },
  { id: 'm2', type: 'NOTE_ADDED', actor: 'a', recordedAt: t, shipmentId: 's1', ws: 'live' },
  { id: 'm2', type: 'NOTE_ADDED', actor: 'a', recordedAt: t, shipmentId: 's1' },
  { id: 'a1', type: 'NOTE_ADDED', actor: 'b', recordedAt: t + 5, shipmentId: 's1' },
] as unknown as KernelEvent[];
const docs: RawDoc[] = [];
for (let i = 0; i < events.length; i += 2000) docs.push({ id: `bat_${i}`, data: { kind: 'batch', events: events.slice(i, i + 2000) } } as unknown as RawDoc);
docs.push({ id: 'plant', data: { kind: 'batch', events: plant } } as unknown as RawDoc);
docs.push({ id: 'dup', data: { kind: 'event', event: events[0] } } as unknown as RawDoc);
const flat = flatten(docs);
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
};
const ser = flat.map((e) => `${e.id}|${e.ws ?? ''}|${e.recordedAt}|${e.actor}`).join('\n');
ok('flatten order unchanged', hash(ser) === '9cce9c7b', hash(ser));
ok('flatten keeps every event once', flat.length === events.length + 4, String(flat.length));
done();
