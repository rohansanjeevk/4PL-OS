// #1472: Emissions tab 2,363 ms at 10,000 shipments; decarbonProgramme was ~670 ms offline.
// pathway() rescanned every shipment per lane to find its top carrier, and optionStats rescanned
// all shipments per lane. Carrier legs are now counted while lanes are built and optionStats gets
// only shipments with a leg on the lane. Hash captured from old code (2,000 shipments, seed 1472).
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { papersFor } from '../../src/kernel/practicepapers';
import { project } from '../../src/kernel/projector';
import { decarbonProgramme, exampleTarget } from '../../src/kernel/decarbon';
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
const list = [...project(events, now).values()];
const clients = [...new Set(list.map((s) => s.plan.clientId))];
const prog = decarbonProgramme({ ships: list, scope: 'team', clientIds: clients, now, cards: new Map(), loads: new Map(), target: exampleTarget(list, 'team', now), example: true });
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
};
ok('programme unchanged', hash(JSON.stringify(prog)) === 'a23d3495');
done();
