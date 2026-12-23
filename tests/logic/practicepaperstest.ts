// Papers for the simulator's imports (#1228): most shipments are ready for customs, some lack a paper, a few disagree
// and now and then there is none; fixed by the seed, never in live, never after arrival, and always said to be made up.
import { ok, done } from './_ok';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';
import { creationEvent, dueEvents, makePlan } from '../../src/kernel/sim';
import { paperEvents, papersFor, paperSet, PRACTICE_HS } from '../../src/kernel/practicepapers';
import { customsReadiness, importLeg, openGaps, transportDue } from '../../src/kernel/customsready';
import { docHits, projectDocs } from '../../src/kernel/docs';
import { project } from '../../src/kernel/projector';
import { sampleDutyTable } from '../../src/kernel/landed';
import { SAMPLE_SKUS } from '../../src/kernel/ref';
import { D } from '../../src/kernel/ids';

const NOW = Date.UTC(2026, 11, 23, 6);
const demo = (seed: number) => {
  const events: KernelEvent[] = [];
  for (let i = 0; i < 100; i++) {
    const { id, plan, createdAt } = makePlan(i, seed, NOW);
    plan.ref = `4PL-T-${i}`;
    const c = creationEvent(id, plan, createdAt);
    const due = dueEvents(project([c], NOW).get(id)!, new Set(), NOW);
    events.push(c, ...due, ...papersFor(id, plan, due, createdAt, NOW));
  }
  return events;
};
const events = demo(4711);
const ships = project(events, NOW);
const read = projectDocs(events);
const rows = customsReadiness({ ships: ships.values(), docs: read.docs, decisions: read.decisions, now: NOW, live: false, duty: sampleDutyTable });
const share = (f: (r: (typeof rows)[number]) => boolean, xs = rows) => xs.filter(f).length / xs.length;
const papers = events.filter((e) => e.type === 'DOC_ATTACHED') as (KernelEvent & { doc: { name: string; excerpt: string; id: string }; shipmentId: string })[];

// ---- the spread, over several demos so one lucky seed proves nothing ----
const many = [1, 22, 333, 4444, 55555].flatMap((s) => {
  const ev = demo(s);
  const d = projectDocs(ev);
  return customsReadiness({ ships: project(ev, NOW).values(), docs: d.docs, decisions: d.decisions, now: NOW, live: false, duty: sampleDutyTable });
});
const said = `${rows.filter((r) => r.ready).length} of ${rows.length} ready; over five demos ${Math.round(share((r) => r.ready, many) * 100)}%`;
ok('most imports are ready, and some are not', share((r) => r.ready, many) > 0.6 && share((r) => r.ready, many) < 0.9, said);
ok('missing, differing and nothing at all each happen', (['missing', 'differs', 'none'] as const).every((k) => many.some((r) => r.gaps.some((g) => g.kind === k))), (['missing', 'differs', 'none'] as const).map((k) => `${k} ${many.filter((r) => r.gaps.some((g) => g.kind === k)).length}`).join(', '));
const setOf = (id: string) => paperSet(ships.get(id)!.plan)!;
ok('a complete set raises nothing it should not', rows.filter((r) => setOf(r.shipmentId).kind === 'complete').every((r) => r.gaps.every((g) => g.optional || g.kind === 'none' || g.kind === 'missing')), rows.filter((r) => setOf(r.shipmentId).kind === 'complete').flatMap((r) => r.gaps.filter((g) => !g.optional).map((g) => `${r.ref} ${g.id} ${g.detail}`)).join('; '));
ok('a planted difference is one gap, and one document exception', [...ships.values()].filter((s) => importLeg(s) && setOf(s.id).kind === 'differs' && read.docs.get(s.id)?.length === setOf(s.id).has.length).every((s) => openGaps(s, { ...read, live: false, now: NOW }).filter((g) => g.kind === 'differs').length === 1));
ok('only planted differences raise the document exception', docHits(ships, read).every((h) => setOf(h.shipmentId).kind === 'differs'), String(docHits(ships, read).length));

// ---- fixed, labelled, sandbox only ----
ok('the same seed gives the same papers', JSON.stringify(demo(4711)) === JSON.stringify(events));
ok('every paper says it is made up', papers.length > 50 && papers.every((p) => p.doc.name.startsWith('Practice ') && p.doc.excerpt.includes('made up')));
ok('each paper has its own id', new Set(papers.map((p) => p.doc.id)).size === papers.length);
ok('nothing is dated in the future or before the shipment', papers.every((p) => p.recordedAt <= NOW && p.recordedAt >= ships.get(p.shipmentId)!.createdAt));
const s = [...ships.values()].find((x) => importLeg(x) && setOf(x.id).kind === 'complete' && (read.docs.get(x.id)?.length ?? 0) >= 3)!;
const act = (x: ShipmentState) => (seq: number, code: string) => x.legs.find((l) => l.seq === seq)?.milestones.find((m) => m.code === code)?.act;
ok('a shipment that is not simulated gets none', papersFor('x', { ...s.plan, sim: undefined }, [], s.createdAt, NOW).length === 0);
ok('the tick adds nothing the log already holds', paperEvents(s.id, s.plan, act(s), s.createdAt, NOW, (id) => events.some((e) => e.id === id)).length === 0);
ok('the tick and the generator give the same papers', JSON.stringify(paperEvents(s.id, s.plan, act(s), s.createdAt, NOW, () => false).map((e) => e.id)) === JSON.stringify(papers.filter((p) => p.shipmentId === s.id).map((p) => p.id)));
ok('none is made up once it has arrived', paperEvents(s.id, s.plan, (_, c) => (c === 'ARRIVED' ? NOW : undefined), s.createdAt, NOW, () => false).length === 0);
const skus = Object.values(SAMPLE_SKUS).flat().map(([sku]) => sku);
ok('every sample item has a six-digit practice code', skus.every((k) => /^\d{6}$/.test(PRACTICE_HS[k.split('-').slice(0, 2).join('-')] ?? '')), skus.filter((k) => !PRACTICE_HS[k.split('-').slice(0, 2).join('-')]).join());

// ---- no papers at all, and a bill nobody can have yet ----
const check = (x: ShipmentState, now = NOW) => customsReadiness({ ships: [x], docs: new Map(), decisions: new Map(), now, live: false, withinDays: 60 })[0];
const bare = check(s);
ok('nothing on record is one line and one message', bare.gaps.length === 1 && bare.gaps[0].id === 'none' && bare.drafts.length === 1 && !bare.ready, bare.drafts[0]?.body);
const leg = importLeg(s)!;
const early = { ...s, legs: s.legs.map((l) => (l.seq === leg.seq ? { ...l, milestones: l.milestones.map((m) => ({ ...m, act: undefined, est: undefined })) } : l)) };
const leaves = leg.milestones.find((m) => m.code === 'DEPARTED')!.plannedAt;
ok('before it sails nobody is asked for the bill', !transportDue(importLeg(early)!, leaves - D) && check(early, leaves - D).unchecked.some((x) => x.includes('not expected yet')) && !/lading|waybill/.test(check(early, leaves - D).gaps[0].ask));
ok('well after it should have sailed, the bill is asked for', transportDue(importLeg(early)!, leaves + 5 * D));
done();
