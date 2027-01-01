// `projectGrowing` keeps a delivered shipment's state while its events are the ones folded last time (#1543). On a log that
// grows, it must give what `project` gives, shipment by shipment and in the same order. Simulated.
import { ok, done } from './_ok';
import { project, projectGrowing } from '../../src/kernel/projector';
import { active } from '../../src/kernel/config';
import { runCompany } from '../../src/kernel/company/run';
import type { RunSettings } from '../../src/kernel/company/contract';
import type { KernelEvent } from '../../src/kernel/types';

const r = runCompany({
  seed: 7,
  start: Date.UTC(2027, 0, 4),
  days: 30,
  stepH: 6,
  size: { clients: 4, lanes: 8, shipmentsPerWeek: 16 },
  decider: { kind: 'rules' } as RunSettings['decider'],
  world: 'ordinary',
  approver: { hours: [9, 18], delayH: 4, minutesEach: 5, assumes: 'about five minutes a decision; not measured', errorRate: 0.05, perDay: 40 },
} as RunSettings);
const log = r.log as KernelEvent[];
const same = (a: Map<string, unknown>, b: Map<string, unknown>) => JSON.stringify([...a]) === JSON.stringify([...b]);

let grown: ReturnType<typeof projectGrowing> | null = null;
let bad = 0, kept = 0, steps = 0;
const start = log[0]?.recordedAt ?? 0;
for (let n = 50; n <= log.length; n += Math.max(1, Math.floor(log.length / 60))) {
  const part = log.slice(0, n);
  const now = Math.max(start, part[n - 1].recordedAt) + 3_600_000;
  const before = grown?.ships;
  grown = projectGrowing(grown, part, now);
  for (const [id, s] of grown.ships) if (before?.get(id) === s) kept++;
  if (!same(grown.ships, project(part, now))) bad++;
  steps++;
}
ok(`on a growing log it gives what project gives at every step (${steps} steps)`, log.length > 1000 && bad === 0, `${bad} steps differ`);
ok('and it does keep delivered shipments', kept > 0, `${kept} kept`);

// with other learned settings, nothing from before is kept
const other = { ...active() };
const a = projectGrowing(null, log, log[log.length - 1].recordedAt, active());
const b = projectGrowing(a, log, log[log.length - 1].recordedAt, other);
ok('under other learned settings every shipment is folded again', [...b.ships].every(([id, s]) => a.ships.get(id) !== s));

done();
