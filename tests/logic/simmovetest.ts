// A move ordered on a simulated shipment changes what happens from the moment it is ordered, and never what already did (#1496).
// `dueEvents` writes the journey out again with the move in it, so a step it brings forward has to stay after the order.
import { ok, done } from './_ok';
import { creationEvent, dueEvents, makePlan } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { candidatesFor } from '../../src/kernel/mitigate';
import type { KernelEvent } from '../../src/kernel/types';

const H = 3_600_000;
const NOW = Date.UTC(2026, 11, 21, 6);
type Step = Extract<KernelEvent, { type: 'MILESTONE' }>;
const acts = (l: KernelEvent[]) => new Map(l.filter((e): e is Step => e.type === 'MILESTONE' && e.classifier === 'ACT').map((e) => [e.id, e]));

let [moves, before, changedPast, sooner] = [0, 0, 0, 0];
for (let i = 0; i < 250; i++) {
  const { id, plan, createdAt } = makePlan(i, 4242, NOW);
  const born = creationEvent(id, plan, createdAt);
  const s0 = project([born], createdAt).get(id)!;
  const natural = dueEvents(s0, new Set(), Infinity);
  // order whatever can be ordered at each hour of the last day of every step, as late as it can still be ordered
  for (const step of acts(natural).values())
    for (const back of [0.2, 1, 3, 8, 20]) {
      const t = step.at - back * H;
      if (t <= createdAt) continue;
      const known = [born, ...natural.filter((e) => e.recordedAt <= t)];
      const s = project(known, t).get(id)!;
      for (const c of candidatesFor(s)) {
        const order = { id: `m${moves}`, aggregateId: id, shipmentId: id, type: 'MITIGATION', kind: c.kind, legSeq: c.legSeq, costInr: c.costInr, planId: 'p', occurredAt: t, recordedAt: t, source: 'manual', actor: 'u1' } as unknown as KernelEvent;
        const has = new Set(known.map((e) => e.id));
        const next = acts(dueEvents(project([...known, order], t).get(id)!, has, Infinity));
        const was = acts(natural.filter((e) => !has.has(e.id)));
        moves++;
        for (const [k, e] of next) {
          const o = was.get(k);
          // a step that had happened by then, with its report still on the way, stays where it was
          if (o && o.at <= t) changedPast += Number(Math.abs(e.at - o.at) > 60_000);
          else if (e.at < t) before++;
          if (o && e.at < o.at - 60_000) sooner++;
        }
      }
    }
}
ok('there were moves to try, and they do bring steps forward', moves > 500 && sooner > 200, `${moves} moves, ${sooner} steps sooner`);
ok('no step a move brings forward happens before the move was ordered', before === 0, String(before));
ok('a step that had already happened stays where it was', changedPast === 0, String(changedPast));
done();
