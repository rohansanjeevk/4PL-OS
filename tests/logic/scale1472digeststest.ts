// #1472: the Analytics Digests tab was 1,014 ms at 10,000 simulated shipments. Profiling the tab's
// pipeline offline put the largest share in dataQuality, which built event maps and ran every check
// for every shipment although its window is 28 days: a shipment with no step time, actual report or
// silent open step that can land in the window is now skipped, and the previous reported step is
// tracked instead of slicing and reversing the milestone list per step. The hash below was captured
// from the old code on this seeded log (2,000 shipments, 180 days, seed 1472), so the data-quality
// scores and all three role digests must come out exactly as before.
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { papersFor } from '../../src/kernel/practicepapers';
import { project } from '../../src/kernel/projector';
import { buildRows } from '../../src/kernel/metrics';
import { scan } from '../../src/kernel/changes';
import { dataQuality } from '../../src/kernel/dataquality';
import { projectMTargets, views } from '../../src/kernel/mtargets';
import { targetFor } from '../../src/kernel/slabudget';
import { kpiTree } from '../../src/kernel/kpitree';
import { HISTORY_W } from '../../src/kernel/mforecast';
import { buildDigest, type DigestRole } from '../../src/kernel/digest';
import { CLIENT, PARTY } from '../../src/kernel/ref';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5;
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
const L = { carrier: (k: string) => PARTY[k]?.name ?? k, lane: (k: string) => k, client: (k: string) => CLIENT[k]?.short ?? k };
const rows = buildRows({ from: now - (HISTORY_W + 1) * 7 * D, to: now }, ships.values(), [], () => ({ source: 'none', expected: [] }) as never, new Map(), new Map());
const findings = scan(rows, now, { internal: true });
const p = projectMTargets(events);
const clients = [...new Set(rows.map((r) => r.s.plan.clientId))].map((c) => ({ clientId: c, ...targetFor(c, new Map()) }));
const targets = views(rows, p.targets, clients.map((c) => ({ clientId: c.clientId, value: c.value, source: c.source })), now);
const dq = dataQuality(ships.values(), now);
const tree = kpiTree(rows.filter((r) => r.deliveredAt >= now - 7 * D), rows.filter((r) => r.deliveredAt >= now - 14 * D && r.deliveredAt < now - 7 * D), 'internal', L);
const digests = (['ops', 'account', 'leadership'] as DigestRole[]).map((role) => buildDigest({ role, now, simulated: true, findings, targets, carriers: dq.carrier, clients: dq.client, tree, label: { client: L.client, carrier: L.carrier } }));
ok('data-quality scores unchanged', hash(JSON.stringify(dq)) === '3e3f2a8a', hash(JSON.stringify(dq)));
ok('all three digests unchanged', hash(JSON.stringify(digests)) === '5f22499e', hash(JSON.stringify(digests)));

// Edge cases for the window skip: a shipment is only skipped when no check can land in the 28 days.
let n = 0;
const ev = (sid: string, code: string, at: number, lagH = 0.5) => ({ id: `e${n++}`, type: 'MILESTONE', classifier: 'ACT', code, legSeq: 1, at, locationId: 'X', aggregateId: sid, shipmentId: sid, occurredAt: at, recordedAt: at + lagH * H, source: 'edi', actor: 'x' });
const ship = (id: string, carrier: string, start: number, acts: [number, number, number?][], delivered = true): any => {
  const codes = ['PICKED_UP', 'DEPARTED', 'ARRIVED', 'DELIVERED'];
  const milestones = codes.map((code, i) => ({ code, plannedAt: start + i * D, locationId: 'X' } as any));
  const evs: any[] = [];
  for (const [i, at, lagH] of acts) {
    evs.push(ev(id, codes[i], at, lagH));
    milestones[i].act = at;
  }
  return { id, plan: { clientId: 'KES', ref: id }, legs: [{ seq: 1, mode: 'road', partyId: carrier, from: 'A', to: 'B', milestones, status: delivered ? 'done' : 'active' }], events: evs, actualDelivery: delivered ? milestones[3].act : undefined };
};
const old = now - 60 * D;
// an old shipment whose only in-window fact is a late-reported actual in its events still counts that report
const lateReport = ship('late1', 'LATECO', old, [[0, old], [1, old + D], [2, old + 2 * D], [3, old + 3 * D]]);
lateReport.events.push(ev('late1', 'DEPARTED', now - D, 10));
const dqLate = dataQuality([lateReport], now);
ok('an in-window actual report on an old shipment still counts as late', dqLate.carrier.length === 1 && dqLate.carrier[0].parts.late.chances === 1 && dqLate.carrier[0].parts.late.problems === 1 && dqLate.carrier[0].parts.conflict.chances === 0);
// an old open shipment is still silent, although every planned time is outside the window
const dqSilent = dataQuality([ship('quiet1', 'QUIETCO', old, [[0, old]], false)], now);
ok('an old open shipment still counts as silent', dqSilent.carrier.length === 1 && dqSilent.carrier[0].parts.silent.chances === 3 && dqSilent.carrier[0].parts.silent.problems === 3);
// wholly old or wholly future shipments contribute nothing
ok('a wholly old shipment contributes nothing', dataQuality([ship('old1', 'OLDCO', old, [[0, old], [1, old + D], [2, old + 2 * D], [3, old + 3 * D]])], now).carrier.length === 0);
ok('a wholly future shipment contributes nothing', dataQuality([ship('fut1', 'FUTCO', now + 10 * D, [[0, now + 10 * D], [1, now + 11 * D], [2, now + 12 * D], [3, now + 13 * D]])], now).carrier.length === 0);
done();
