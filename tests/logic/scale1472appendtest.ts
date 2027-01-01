// #1472: the append paths #1715 left behind. Profiling offline at 10,000 shipments
// (seed 1472, 180 days, 105,332 events) put `eventVersions` at about 25 ms on every
// append and snapshot reuse through `projectWith` at about 45 ms, regrouping and
// re-fingerprinting the whole log each call; the identity check that now guards both
// is under 1 ms. An append — a new array holding the same event objects with the new
// ones after them — now fingerprints and groups only its tail. The hashes below were
// captured from the old code on this seeded log (2,000 shipments), and every step is
// also checked against a full scan / full replay worked out here, order included.
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { papersFor } from '../../src/kernel/practicepapers';
import { project } from '../../src/kernel/projector';
import { snapshot, projectWith } from '../../src/kernel/snapshot';
import { eventVersions } from '../../src/kernel/projectionmemo';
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
// the old full scan, restated: the differential every step is checked against
const fullVersions = (evs: KernelEvent[]) => {
  const out = new Map<string, { n: number; hash: number }>();
  for (const e of evs) {
    let v = out.get(e.type);
    if (!v) out.set(e.type, (v = { n: 0, hash: 0x811c9dc5 }));
    v.n++;
    v.hash = Math.imul(v.hash ^ (e.recordedAt | 0), 0x01000193) >>> 0;
    v.hash = Math.imul(v.hash ^ (e.id.length * 131 + (e.id.charCodeAt(0) || 0) * 17 + (e.id.charCodeAt(e.id.length - 1) || 0)), 0x01000193) >>> 0;
  }
  return out;
};
const versionsText = (m: Map<string, { n: number; hash: number }>) => [...m].map(([t, v]) => `${t}:${v.n}:${v.hash}`).join(';');
const sameVersions = (evs: KernelEvent[]) => versionsText(eventVersions(evs)) === versionsText(fullVersions(evs));
const sameFigures = (a: Map<string, unknown>, b: Map<string, unknown>) =>
  a.size === b.size && [...a.keys()].join() === [...b.keys()].join() && [...a].every(([k, v]) => JSON.stringify(v) === JSON.stringify(b.get(k)));

const v0 = eventVersions(events);
ok('seeded versions unchanged', hash(versionsText(v0)) === '8a2f0fa9', hash(versionsText(v0)));
ok('the first scan equals a full scan', sameVersions(events));
ok('an unchanged log keeps its versions map', eventVersions(events) === v0);
ok('a copy of the same log keeps its versions map', eventVersions([...events]) === v0);

const touched = events[0];
const note = { id: 'append-note', type: 'DISRUPTION', shipmentId: touched.shipmentId, recordedAt: coarse, occurredAt: coarse, actor: 'me' } as unknown as KernelEvent;
const step1 = [...events, note];
const v1 = eventVersions(step1);
ok('an append equals a full scan', versionsText(v1) === versionsText(fullVersions(step1)));
ok('the earlier map keeps the versions it was handed out with', hash(versionsText(v0)) === '8a2f0fa9' && v1.get('DISRUPTION') !== v0.get('DISRUPTION'));
const untouchedType = [...v0.keys()].find((t) => t !== 'DISRUPTION')!;
ok('an untouched type keeps its entry', v1.get(untouchedType) === v0.get(untouchedType));
const step2 = [...step1, { ...note, id: 'append-note-2', type: 'NOTE_ADDED' } as KernelEvent];
ok('a second append, of a type the log had not seen, equals a full scan', sameVersions(step2));

// a log that is not the kept one plus a tail must never read the kept versions
const replaced = [...step2];
replaced[replaced.length - 1] = { ...note, id: 'append-note-3' } as KernelEvent;
ok('a same-length replacement equals a full scan', sameVersions(replaced));
ok('a shorter log equals a full scan', sameVersions(events));
const inserted = [...events.slice(0, 100), note, ...events.slice(100)];
ok('an event written into the middle equals a full scan', sameVersions(inserted));
ok('an append after a regroup equals a full scan', sameVersions([...inserted, { ...note, id: 'append-note-4' } as KernelEvent]));
// the same length and prefix but a different tail, after the longer log was kept
ok('a divergent tail of the same length equals a full scan', sameVersions([...events, { ...note, id: 'append-note-5', type: 'MILESTONE' } as KernelEvent]));

// snapshot reuse: the same steps against a full replay
const snap0 = snapshot(events, coarse);
const shipHash = (m: Map<string, { id: string; status: string; currentLeg: number; plannedEta: number; predictedEta: number; actualDelivery?: number; driftH: number; lastEventAt: number; modes: string[]; legs: { status: string; milestones: { act?: number; est?: number; pod?: boolean }[] }[] }>) =>
  hash([...m.values()].map((s) => [s.id, s.status, s.currentLeg, s.plannedEta, s.predictedEta, s.actualDelivery, s.driftH, s.lastEventAt, s.modes.join('+'), s.legs.map((l) => l.status + ':' + l.milestones.map((x) => `${x.act ?? ''}/${x.est ?? ''}/${x.pod ? 'p' : ''}`).join(',')).join(';')].join('|')).join('\n'));
ok('seeded figures unchanged', shipHash(projectWith(snap0, events, coarse).ships as never) === '1490428d');
const before = projectWith(snap0, events, coarse);
const r1 = projectWith(before.snap, step1, coarse);
ok('an append through projectWith equals a full replay', sameFigures(r1.ships, project(step1, coarse)));
ok('an append refolds only its shipment', r1.reused >= before.ships.size - 1, `${r1.reused}/${before.ships.size}`);
const { id: newId, plan, createdAt } = makePlan(2000, 1472, now, 180);
const step3 = [...step1, creationEvent(newId, plan, createdAt)];
const r2 = projectWith(r1.snap, step3, coarse);
ok('an appended shipment equals a full replay, order included', sameFigures(r2.ships, project(step3, coarse)) && [...r2.ships.keys()].at(-1) === newId);
ok('a coarse tick after appends equals a full replay', sameFigures(projectWith(r2.snap, step3, coarse + 300_000).ships, project(step3, coarse + 300_000)));
// branching: an older snapshot reused after its grouping was extended by a later call
// must not read that extended grouping as its own
const branch = [...events, { ...note, id: 'append-branch', type: 'MILESTONE' } as KernelEvent];
ok('an older snapshot with a different append equals a full replay', sameFigures(projectWith(snap0, branch, coarse).ships, project(branch, coarse)));
ok('an older snapshot with its own log again equals a full replay', sameFigures(projectWith(snap0, events, coarse).ships, project(events, coarse)));
const replacedShips = [...step3];
replacedShips[replacedShips.length - 1] = { ...note, id: 'append-note-6', shipmentId: newId } as KernelEvent;
ok('a same-length replacement equals a full replay', sameFigures(projectWith(r2.snap, replacedShips, coarse).ships, project(replacedShips, coarse)));
ok('a shorter log equals a full replay', sameFigures(projectWith(r2.snap, events, coarse).ships, project(events, coarse)));
ok('an event written into the middle equals a full replay', sameFigures(projectWith(r2.snap, inserted, coarse).ships, project(inserted, coarse)));
done();
