// #1472: the fold’s beneficiaries at 10,000 shipments. Profiling the projection paths the
// map-free fold (#1714) does not touch — the incremental projector, snapshot reuse and
// the analytics rows — offline on the seeded log (10,000 shipments, 180 days, seed 1472,
// 105,332 events) put a one-event append through `makeProjector` at about 45 ms, of which
// regrouping and re-fingerprinting the whole log was about 33 ms; the same array at the same
// or the next coarse clock was about 6 ms, `eventVersions` about 25 ms and the analytics
// compute about 20 ms. An append now groups and fingerprints only the appended tail, after
// checking every kept event stands identical at the head of the new array; anything else is
// regrouped in full. The hash below was captured from the old code on this seeded log
// (2,000 shipments), and every step is also checked against a full replay.
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { papersFor } from '../../src/kernel/practicepapers';
import { project } from '../../src/kernel/projector';
import { makeProjector } from '../../src/kernel/snapshot';
import type { KernelEvent } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 28, 12);
const coarse = Math.floor(now / 300_000) * 300_000;
const events: KernelEvent[] = [];
for (let i = 0; i < 2000; i++) {
  const { id, plan, createdAt } = makePlan(i, 1472, now, 180);
  const created = creationEvent(id, plan, createdAt);
  const fake = project([created], now).get(id)!;
  const due = dueEvents(fake, new Set(), now);
  events.push(created, ...due, ...papersFor(id, plan, due, createdAt, now));
}
events.sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1));
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
};
const shipHash = (m: Map<string, { id: string; status: string; currentLeg: number; plannedEta: number; predictedEta: number; actualDelivery?: number; driftH: number; lastEventAt: number; modes: string[]; legs: { status: string; milestones: { act?: number; est?: number; pod?: boolean }[] }[] }>) =>
  hash([...m.values()].map((s) => [s.id, s.status, s.currentLeg, s.plannedEta, s.predictedEta, s.actualDelivery, s.driftH, s.lastEventAt, s.modes.join('+'), s.legs.map((l) => l.status + ':' + l.milestones.map((x) => `${x.act ?? ''}/${x.est ?? ''}/${x.pod ? 'p' : ''}`).join(',')).join(';')].join('|')).join('\n'));
const sameFigures = (a: Map<string, unknown>, b: Map<string, unknown>) =>
  a.size === b.size && [...a.keys()].join() === [...b.keys()].join() && [...a].every(([k, v]) => JSON.stringify(v) === JSON.stringify(b.get(k)));

const projector = makeProjector();
const first = projector(events, coarse);
ok('seeded figures unchanged', shipHash(first.ships) === '1490428d', shipHash(first.ships));
ok('first projection equals a full replay', sameFigures(first.ships, project(events, coarse)));

// appends land as a new array holding the same event objects with the new ones after them:
// one about a delivered shipment, one about a shipment the log has never seen, then another
// about the first — each step must give the full replay’s figures and order, refolding only
// the shipment each append touches
const touched = [...first.ships.values()].find((s) => s.actualDelivery)!;
const touchedEvents = touched.events.length;
const note = { id: 'append-note', type: 'DISRUPTION', shipmentId: touched.id, recordedAt: coarse, occurredAt: coarse, actor: 'me' } as unknown as KernelEvent;
const step1 = [...events, note];
const r1 = projector(step1, coarse);
ok('an append equals a full replay', sameFigures(r1.ships, project(step1, coarse)));
ok('an append refolds only its shipment', r1.reused === first.ships.size - 1 && [...r1.ships].every(([id, s]) => id === touched.id || first.ships.get(id) === s), `${r1.reused} reused`);
ok('the earlier state keeps the events it was folded from', touched.events.length === touchedEvents && r1.ships.get(touched.id)!.events.length === touchedEvents + 1);

const { id: newId, plan, createdAt } = makePlan(2000, 1472, now, 180);
const step2 = [...step1, creationEvent(newId, plan, createdAt)];
const r2 = projector(step2, coarse);
ok('an appended shipment equals a full replay, order included', sameFigures(r2.ships, project(step2, coarse)) && [...r2.ships.keys()].at(-1) === newId);

const step3 = [...step2, { ...note, id: 'append-note-2' } as KernelEvent];
const r3 = projector(step3, coarse);
ok('a second append about the same shipment equals a full replay', sameFigures(r3.ships, project(step3, coarse)));
ok('a coarse tick after appends equals a full replay', sameFigures(projector(step3, coarse + 300_000).ships, project(step3, coarse + 300_000)));

// a log that is not the kept one plus a tail must never read the kept grouping: the same
// length with one event replaced, a shorter log, and an event written into the middle
const replaced = [...step3];
replaced[replaced.length - 1] = { ...note, id: 'append-note-3', shipmentId: newId } as KernelEvent;
ok('a same-length replacement equals a full replay', sameFigures(projector(replaced, coarse).ships, project(replaced, coarse)));
ok('a shorter log equals a full replay', sameFigures(projector(events, coarse).ships, project(events, coarse)));
const inserted = [...events.slice(0, 100), note, ...events.slice(100)];
ok('an event written into the middle equals a full replay', sameFigures(projector(inserted, coarse).ships, project(inserted, coarse)));
// and appending again after a regroup still extends from the regrouped log
const step4 = [...inserted, { ...note, id: 'append-note-4' } as KernelEvent];
ok('an append after a regroup equals a full replay', sameFigures(projector(step4, coarse).ships, project(step4, coarse)));
done();
