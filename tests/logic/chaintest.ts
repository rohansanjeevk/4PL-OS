// Tamper-evident history: verification passes on an untouched log and names the first broken link when an
// event is changed, removed, reordered or back-dated; seals chain to each other; a proof file checks alone.
import { ok, done } from './_ok';
import { canon, chainOf, makeSeal, proofOf, verify, verifyProof, type Seal } from '../../src/kernel/chain';
import { makePlan, creationEvent, script } from '../../src/kernel/sim';
import type { KernelEvent } from '../../src/kernel/types';

const H = 36e5, now = Date.UTC(2026, 11, 15, 10);
ok('the same event gives the same JSON whatever its key order', canon({ b: 1, a: { d: [1, 2], c: 'x' } }) === canon({ a: { c: 'x', d: [1, 2] }, b: 1 }) && canon({ a: 1, u: undefined }) === canon({ a: 1 }));

const { id, plan, createdAt } = makePlan(3, 99, now, 40);
const evs: KernelEvent[] = [creationEvent(id, plan, createdAt), ...script(id, plan, [])].filter((e) => e.recordedAt <= now).sort((a, b) => a.recordedAt - b.recordedAt);
const sealEvent = (seal: Seal, at: number): KernelEvent => ({ id: `seal-${seal.head.slice(0, 8)}`, aggregateId: `chain:${id}`, shipmentId: id, type: 'CHAIN_SEALED', seal, occurredAt: at, recordedAt: at, source: 'system', actor: 'u' }) as KernelEvent;

const run = async () => {
  ok('a history with no seal is reported as unsealed', (await verify(id, evs)).status === 'unsealed');
  const s1 = (await makeSeal(id, evs, null, now))!;
  const log = [...evs, sealEvent(s1, now)];
  const v = await verify(id, log);
  ok('an untouched history verifies', v.status === 'intact' && v.covered === evs.length && v.since === 0, `${v.covered} events`);
  ok('sealing again with nothing new writes nothing', (await makeSeal(id, log, s1, now + H)) === null);
  ok('the chain runs the same each time', (await chainOf(evs)).map((l) => l.hash).join() === (await chainOf([...evs].reverse())).map((l) => l.hash).join());

  // changed
  const k = Math.floor(evs.length / 2);
  const changed = log.map((e, i) => (i === k && e.type === 'MILESTONE' ? { ...e, at: e.at + 6 * H } : i === k ? { ...e, actor: 'someone else' } : e)) as KernelEvent[];
  const vc = await verify(id, changed);
  ok('a changed event breaks the chain at that event, and is named', vc.status === 'broken' && vc.firstBreak!.id === evs[k].id && /changed/.test(vc.firstBreak!.what), vc.firstBreak?.what);
  // removed
  const removed = log.filter((_, i) => i !== k);
  const vr = await verify(id, removed);
  ok('a removed event is found', vr.status === 'broken' && vr.firstBreak!.index === k && /(out of place|missing)/.test(vr.firstBreak!.what), vr.firstBreak?.what);
  // back-dated insert
  const fake = { ...evs[k], id: 'evt_fake', recordedAt: evs[k].recordedAt - 1 } as KernelEvent;
  const vb = await verify(id, [...log, fake]);
  ok('an event added with an earlier date is found', vb.status === 'broken' && vb.firstBreak!.id === 'evt_fake' && /added with an earlier date/.test(vb.firstBreak!.what), vb.firstBreak?.what);
  // reordered: two events swap their recorded times
  const a = 1, b = 2;
  const swapped = log.map((e, i) => (i === a ? { ...e, recordedAt: log[b].recordedAt + 1 } : e)) as KernelEvent[];
  const vs = await verify(id, swapped);
  ok('reordered events are found', vs.status === 'broken' && vs.firstBreak!.index <= b, vs.firstBreak?.what);
  // new events after the seal are not a break
  const later = { ...evs[evs.length - 1], id: 'evt_later', recordedAt: now + 2 * H } as KernelEvent;
  const fresh = { ...evs[evs.length - 1], id: 'evt_fresh', recordedAt: now - 60_000 } as KernelEvent;
  const sf = (await makeSeal(id, [...evs, fresh], null, now))!;
  ok('an event recorded in the last few minutes is left for the next seal', sf.count === evs.length && !sf.ids.includes('evt_fresh'));
  const vl = await verify(id, [...log, later]);
  ok('events recorded after the last seal are reported as not yet covered, not as a break', vl.status === 'intact' && vl.since === 1);
  // seals chain
  const s2 = (await makeSeal(id, [...log, later], s1, now + 3 * H))!;
  const log2 = [...log, later, sealEvent(s2, now + 3 * H)];
  ok('a second seal follows from the first', s2.prevSeal === s1.head && (await verify(id, log2)).status === 'intact' && (await verify(id, log2)).seals === 2);
  const forged = { ...s2, prevSeal: 'f'.repeat(64) };
  const vf = await verify(id, [...log, later, sealEvent(forged, now + 3 * H)]);
  ok('a seal that does not follow from the one before is caught', vf.status === 'broken' && /does not follow/.test(vf.firstBreak!.what));

  // proof file
  const p = await proofOf(id, plan.ref, log2);
  const pv = await verifyProof(p);
  ok('an exported proof checks on its own', pv.ok, pv.what);
  const bad = JSON.parse(JSON.stringify(p));
  bad.events[3].recordedAt += 1000;
  ok('a proof file changed after export fails, naming the link', !(await verifyProof(bad)).ok);
  const bad2 = JSON.parse(JSON.stringify(p));
  bad2.events[2].actor = 'x';
  bad2.links = (await chainOf(bad2.events)).map((l) => l.hash);
  const r2 = await verifyProof(bad2);
  ok('a proof file rebuilt after an edit still fails against its seal', !r2.ok && /seal/.test(r2.what), r2.what);
  done();
};
await run();
