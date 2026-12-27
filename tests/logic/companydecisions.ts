// The practice year (#1519, point 3), as a diagnostic: what the stand-in person decides in each deciding way, by kind of
// item, duty and action, for one seed of the 20-seed comparison (1001, rough world, 90 days, the comparison's settings).
// Prints a table a way. Simulated. DAYS, SEED and WORLD change the run.
import { runCompany } from '../../src/kernel/company/run';
import { makeWorld } from '../../src/kernel/company/people';
import { runSettings } from '../../src/kernel/company/score';
import type { MakeWorld } from '../../src/kernel/company/contract';
const days = Number(process.env.DAYS ?? 90);
const seed = Number(process.env.SEED ?? 1001);
const world = (process.env.WORLD ?? 'rough') as 'rough' | 'ordinary';
for (const kind of ['rules', 'agents-propose', 'agents-alone'] as const) {
  const tally = new Map<string, number>();
  const wrap: MakeWorld = (s) => {
    const w = makeWorld(s);
    return { ...w, decide: (item, at) => { const d = w.decide(item, at); if (d) { const k = `${item.kind} ${item.duty ?? ''} ${item.action ?? ''} ${item.id.split(':')[0].replace(/^(AP|ABK)_.*/, '$1')}`; tally.set(k, (tally.get(k) ?? 0) + 1); } return d; } };
  };
  const r = runCompany(runSettings({ start: Date.UTC(2027, 0, 4), days, stepH: 6, size: { clients: 4, lanes: 8, shipmentsPerWeek: 16 }, world, approver: { hours: [9, 18], delayH: 4, minutesEach: 5, assumes: 'x', errorRate: 0.05, perDay: 40 } }, seed, kind), undefined, { makeWorld: wrap });
  console.log(`${kind}: ${r.decisions.length} decisions, ${r.log.filter((e) => e.type === 'AGENT_DONE' && (e as { alone?: boolean }).alone).length} done alone`);
  for (const [k, n] of [...tally].sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(5)} ${k}`);
}
