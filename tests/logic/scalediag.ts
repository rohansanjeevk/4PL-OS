// Scale diagnostic (#100): how long the kernel's main steps take at 1,000, 5,000 and 10,000 shipments.
// Prints a table; set SCALE_N=2000,8000 to choose sizes. Not a test: timings depend on the machine.
import { makePlan, creationEvent, script } from '../../src/kernel/sim';
import { World, DEFAULT_WORLD } from '../../src/kernel/world';
import { project, flatten } from '../../src/kernel/projector';
import { deriveExceptions } from '../../src/kernel/rules';
import { scoreCarriers, DEFAULT_WEIGHTS } from '../../src/kernel/carrierscore';
import { laneVolumes } from '../../src/kernel/rfq';
import { snapshot, projectFrom } from '../../src/kernel/snapshot';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5;
const sizes = (process.env.SCALE_N ?? '1000,5000,10000').split(',').map(Number);
const ms = (f: () => unknown) => {
  const t = performance.now();
  const r = f();
  return [Math.round(performance.now() - t), r] as const;
};
const now = Math.floor(Date.now() / D) * D;
console.log('shipments | events | generate | flatten | project | snapshot+20 new | exceptions | carrier scores | lanes');
for (const n of sizes) {
  const W = new World({ ...DEFAULT_WORLD, seed: 7 });
  const [gen, events] = ms(() => {
    const out: KernelEvent[] = [];
    for (let i = 0; i < n; i++) {
      const { id, plan, createdAt } = makePlan(i, 77, now, 180);
      out.push(creationEvent(id, plan, createdAt), ...script(id, plan, [], W));
    }
    return out.sort((a, b) => a.recordedAt - b.recordedAt);
  });
  const docs = (events as KernelEvent[]).map((e) => ({ id: e.id, data: { kind: 'event', event: e } }));
  const [fl, evs] = ms(() => flatten(docs as any));
  const [pr, ships] = ms(() => project(evs as KernelEvent[], now));
  const all = evs as KernelEvent[];
  const snap = snapshot(all.slice(0, all.length - 20), now);
  const [inc] = ms(() => projectFrom(snap, all, now));
  const [ex] = ms(() => deriveExceptions(ships as any, all, now));
  const [cs] = ms(() => scoreCarriers({ ships: [...(ships as Map<string, any>).values()], invoices: [], tenders: [], from: now - 90 * D, to: now, weights: DEFAULT_WEIGHTS }));
  const [lv] = ms(() => laneVolumes((ships as Map<string, any>).values(), now - 90 * D, now));
  console.log(`${n} | ${all.length} | ${gen} ms | ${fl} ms | ${pr} ms | ${inc} ms | ${ex} ms | ${cs} ms | ${lv} ms`);
}
