// #1472: the three kernel speed fixes at 10,000 shipments must give exactly
// the figures the old code gave. Hashes below were captured from the old code
// on this seeded log (2,000 shipments, 180 days, seed 1472) before the fixes:
// projector leg/milestone indexing, inventory move grouping, and hoisting
// REF_KEYS entries out of buildIndex's per-shipment loop.
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { papersFor } from '../../src/kernel/practicepapers';
import { project } from '../../src/kernel/projector';
import { projectInventory } from '../../src/kernel/inventory';
import { buildIndex } from '../../src/kernel/intake';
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
ok('project figures unchanged', hash([...shipments.values()].map((s) => [s.id, s.status, s.currentLeg, s.plannedEta, s.predictedEta, s.actualDelivery, s.driftH, s.lastEventAt, s.legs.map((l) => l.status + ':' + l.milestones.map((m) => `${m.act ?? ''}/${m.est ?? ''}`).join(',')).join(';')].join('|')).join('\n')) === '1d9d2ef');
const inv = projectInventory(events, shipments.values(), now);
ok('inventory figures unchanged', inv.positions.length === 46 && hash(JSON.stringify(inv.positions)) === '5dfa567d');
const idx = buildIndex([...shipments.values()]);
ok('buildIndex figures unchanged', idx.size === 10330 && hash([...idx.entries()].sort().map(([k, v]) => k + '=' + v).join('\n')) === 'c7578365');
done();
