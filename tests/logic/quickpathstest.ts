// The agents' gate asks a duty only about what changed, or keeps its last look, when little has changed (#2128). Those
// quick paths must give exactly what a full look gives: on short seeded practice runs, with the gate's check on, every
// quick answer is compared with a full `propose` at the same moment. Simulated.
import { ok, done } from './_ok';
import { quickCheck } from '../../src/kernel/agents/gate';
import { quietWorld, runCompany } from '../../src/kernel/company/run';
import type { RunSettings } from '../../src/kernel/company/contract';

const days = Number(process.env.QUICK_DAYS ?? 21);
const settings = (seed: number): RunSettings => ({
  seed,
  start: Date.UTC(2027, 0, 4),
  days,
  stepH: 6,
  size: { clients: 4, lanes: 8, shipmentsPerWeek: 16 },
  decider: { kind: 'agents-propose' } as RunSettings['decider'],
  world: 'ordinary',
  approver: { hours: [9, 18], delayH: 4, minutesEach: 5, assumes: 'about five minutes a decision; not measured', errorRate: 0.05, perDay: 40 },
});

quickCheck.on = true;
try {
  for (const [seed, world] of [[7, 'quiet'], [3, 'ordinary']] as const) {
    quickCheck.misses.length = 0;
    const r = runCompany(settings(seed), undefined, { keep: true, ...(world === 'quiet' ? { makeWorld: quietWorld } : {}) });
    const by = new Map<string, number>();
    for (const m of quickCheck.misses) by.set(`${m.duty} (${m.path})`, (by.get(`${m.duty} (${m.path})`) ?? 0) + 1);
    ok(`${world} world, seed ${seed}, ${days} days: every quick answer is what a full look gives`, r.log.length > 1000 && !quickCheck.misses.length, `${r.log.length} events; ${[...by].map(([k, v]) => `${v}× ${k}`).join(', ')}; first: ${quickCheck.misses[0]?.why.slice(0, 300) ?? ''}`);
  }
} finally {
  quickCheck.on = false;
  quickCheck.misses.length = 0;
}

done();
