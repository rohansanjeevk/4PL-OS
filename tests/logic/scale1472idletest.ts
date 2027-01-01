// #1472 idle tick: Shipments sat at 1,234 ms of long tasks per idle 45 s at 10,000 shipments,
// Exceptions 723, Radar 750, Client billing 1,760, Analytics 1,919. The kernel’s heavy projections
// already sat on the five-minute coarse clock, but demurrage boxes, partner onboarding and the
// supply hits sat on the minute clock: every idle minute rebuilt every box, rescanned the whole
// log for partner documents, and their fresh identities re-ran the exceptions projection (with
// its worker copy of the fleet) although its own key was coarse. Those now sit on the coarse
// clock, recorded returns fold once per return event, and the projector keeps the log’s grouping
// and fingerprints by array identity so a coarse tick over an unchanged log refolds only the
// shipments still moving. Hashes captured from the old code (2,000 shipments, seed 1472), with
// planted edge cases: a recorded empty return, a partner document expiring inside the coarse
// slot (still “expiring” at the floored clock, never a window end) and one already lapsed.
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { papersFor } from '../../src/kernel/practicepapers';
import { project } from '../../src/kernel/projector';
import { makeProjector } from '../../src/kernel/snapshot';
import { boxes, dndHits, projectReturns, DEFAULT_TERMS } from '../../src/kernel/dnd';
import { projectOnboarding } from '../../src/kernel/onboarding';
import type { KernelEvent } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 28, 12);
const coarseNow = Math.floor(now / 300_000) * 300_000;
const events: KernelEvent[] = [];
for (let i = 0; i < 2000; i++) {
  const { id, plan, createdAt } = makePlan(i, 1472, now, 180);
  const created = creationEvent(id, plan, createdAt);
  const fake = project([created], now).get(id)!;
  const due = dueEvents(fake, new Set(), now);
  events.push(created, ...due, ...papersFor(id, plan, due, createdAt, now));
}
events.sort((a, b) => a.recordedAt - b.recordedAt);
const ships = project(events, now);
const list = [...ships.values()];
const ocean = list.find((s) => s.legs.some((l) => l.mode === 'ocean'))!;
const oceanLeg = ocean.legs.find((l) => l.mode === 'ocean')!;
const planted = [
  { id: 'plant-return', type: 'CONTAINER_RETURNED', shipmentId: ocean.id, legSeq: oceanLeg.seq, at: coarseNow - 3600000, occurredAt: coarseNow - 3600000, recordedAt: coarseNow - 3600000, source: 'manual', actor: 'me' },
  { id: 'plant-doc1', type: 'PARTNER_DOC_SET', shipmentId: '_partners', subject: 'carrier:MAEU', doc: { id: 'd1', kind: 'insurance', name: 'Cover', expiresAt: coarseNow + 60000 }, occurredAt: coarseNow - 86400000, recordedAt: coarseNow - 86400000, source: 'manual', actor: 'me' },
  { id: 'plant-doc2', type: 'PARTNER_DOC_SET', shipmentId: '_partners', subject: 'carrier:MSCU', doc: { id: 'd2', kind: 'licence', name: 'Licence', expiresAt: coarseNow - 1 }, occurredAt: coarseNow - 86400000, recordedAt: coarseNow - 86400000, source: 'manual', actor: 'me' },
] as unknown as KernelEvent[];
const events2 = [...events, ...planted];
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
};
const bs = boxes(ships.values(), () => DEFAULT_TERMS, () => 1, projectReturns(events2), coarseNow, true);
ok('boxes unchanged at the coarse clock', hash(JSON.stringify(bs)) === '34c6f3fc', hash(JSON.stringify(bs)));
ok('the planted return is the box’s return, not the simulated one', bs.some((b) => b.shipmentId === ocean.id && b.legSeq === oceanLeg.seq && !b.returnSimulated));
ok('dnd hits unchanged', hash(JSON.stringify(dndHits(bs, now))) === '741638a5');
const onboarding = projectOnboarding(events2, coarseNow);
ok('onboarding unchanged at the coarse clock', hash(JSON.stringify([...onboarding.partners])) === 'e84c3cfd');
ok('a document expiring inside the slot is not yet expired at its floor', onboarding.partners.get('carrier:MAEU')?.docs[0]?.state === 'expiring');
ok('a document lapsed before the floor is expired', onboarding.partners.get('carrier:MSCU')?.docs[0]?.state === 'expired');

// the projector over an unchanged log at the next coarse slot: same figures as the old regrouping
// path, delivered states keep their identity, and only the moving shipments refold
const projector = makeProjector();
const first = projector(events, coarseNow);
const next = projector(events, coarseNow + 300_000);
ok('projector figures unchanged at the next slot', hash(JSON.stringify([...next.ships.values()].map((s) => [s.id, s.status, s.driftH, s.predictedEta]))) === '5a447190');
ok('delivered shipments keep their identity across the slot', [...next.ships.values()].filter((s) => s.actualDelivery).every((s) => first.ships.get(s.id) === s));
ok('the next slot equals a full replay at that clock', JSON.stringify([...next.ships]) === JSON.stringify([...project(events, coarseNow + 300_000)]));
// a divergent log of the same length is regrouped, never read from the kept grouping
const divergent = events.map((e, i) => (i === events.length - 1 ? { ...e, id: 'divergent-last', recordedAt: e.recordedAt + 1 } : e)) as KernelEvent[];
const after = projector(divergent, coarseNow + 300_000);
ok('a same-length divergent log equals its full replay', JSON.stringify([...after.ships]) === JSON.stringify([...project(divergent, coarseNow + 300_000)]));
done();
