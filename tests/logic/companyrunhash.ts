// The practice year's runner (#1471), as a diagnostic: a fingerprint of whole runs (log, refusals, decisions, Intake items
// and day marks) over seeds, ways and worlds, so that a change meant to make the runner faster can be shown to change
// nothing it writes. Prints one line a case. KEEP=0 works every projection out again each time. Simulated.
import { createHash } from 'node:crypto';
import { quietWorld, runCompany } from '../../src/kernel/company/run';
import type { DeciderKind, RunSettings } from '../../src/kernel/company/contract';

const days = Number(process.env.DAYS ?? 60);
const ways = (process.env.WAYS ?? 'nobody,rules,agents-propose,agents-alone').split(',') as DeciderKind[];
const seeds = (process.env.SEEDS ?? '3,7').split(',').map(Number);
const worlds = (process.env.WORLDS ?? 'quiet,ordinary').split(',');
const settings = (seed: number, kind: DeciderKind, world: string): RunSettings => ({
  seed,
  start: Date.UTC(2027, 0, 4),
  days,
  stepH: 6,
  size: { clients: 4, lanes: 8, shipmentsPerWeek: 16 },
  decider: { kind } as RunSettings['decider'],
  world: world === 'quiet' ? 'ordinary' : (world as RunSettings['world']),
  approver: { hours: [9, 18], delayH: 4, minutesEach: 5, assumes: 'about five minutes a decision; not measured', errorRate: 0.05, perDay: 40 },
});
for (const world of worlds)
  for (const seed of seeds)
    for (const kind of ways) {
      const t0 = performance.now();
      const r = runCompany(settings(seed, kind, world), undefined, { keep: process.env.KEEP !== '0', ...(world === 'quiet' ? { makeWorld: quietWorld } : {}) });
      const secs = (performance.now() - t0) / 1000;
      const h = createHash('sha256').update(JSON.stringify({ log: r.log, refusals: r.refusals, decisions: r.decisions, staging: r.staging, days: r.days, truth: r.truth })).digest('hex').slice(0, 16);
      console.log(`${world} seed ${seed} ${kind} ${days}d: ${h} (${r.log.length} events, ${secs.toFixed(1)} s)`);
    }
