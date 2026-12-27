// The practice year's comparison (#1376), as a diagnostic: one made-up company run four ways (doing nothing, rules with
// a person, agents that only propose, agents acting inside limits) over many seeds, scored by score.ts. Prints the
// headline, worst news first, every row with its range and verdict, and the wall time. Simulated.
//
//   pnpm check companyscore                      20 seeds, 90 days, worlds ordinary and rough
//   SEEDS=4 DAYS=30 WORLDS=ordinary pnpm check companyscore
//
// Runs go to worker threads (Node's own worker_threads), one run at a time each, because a run sets module state.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { runCompany } from '../../src/kernel/company/run';
import { compareDetails, runSettings, scoreDetail, slimDetail, WAY_LABEL, type ScoreDetail } from '../../src/kernel/company/score';
import { DECIDERS, type DeciderKind, type Roughness, type RunSettings } from '../../src/kernel/company/contract';

const days = Number(process.env.DAYS ?? 90);
const nSeeds = Number(process.env.SEEDS ?? 20);
const worlds = (process.env.WORLDS ?? 'ordinary,rough').split(',') as Roughness[];
const threads = Number(process.env.THREADS ?? Math.max(1, availableParallelism() - 2));
const seeds = Array.from({ length: nSeeds }, (_, i) => 1001 + i);
const base = (world: Roughness): Omit<RunSettings, 'seed' | 'decider'> => ({
  start: Date.UTC(2027, 0, 4),
  days,
  stepH: 6,
  size: { clients: 4, lanes: 8, shipmentsPerWeek: 16 },
  world,
  approver: { hours: [9, 18], delayH: 4, minutesEach: 5, assumes: 'about five minutes a decision; not measured', errorRate: 0.05, perDay: 40 },
});

interface Job {
  world: Roughness;
  seed: number;
  kind: DeciderKind;
}
interface Done extends Job {
  detail: ScoreDetail;
  ms: number;
}

if (!isMainThread) {
  parentPort!.on('message', (j: Job | null) => {
    if (!j) return process.exit(0);
    const t0 = performance.now();
    const detail = slimDetail(scoreDetail(runCompany(runSettings(base(j.world), j.seed, j.kind))));
    parentPort!.postMessage({ ...j, detail, ms: performance.now() - t0 } satisfies Done);
  });
} else {
  const t0 = performance.now();
  // the slow ways first, so the threads finish together
  const order: DeciderKind[] = ['agents-alone', 'agents-propose', 'rules', 'nobody'];
  const jobs: Job[] = worlds.flatMap((world) => order.flatMap((kind) => seeds.map((seed) => ({ world, seed, kind }))));
  const results: Done[] = [];
  const file = fileURLToPath(import.meta.url);
  console.log(`Simulated. ${jobs.length} runs (${worlds.join(' and ')}, ${nSeeds} seeds, ${days} days, 16 shipments a week) on ${threads} threads.`);
  await new Promise<void>((resolve, reject) => {
    let next = 0,
      live = 0;
    const feed = (w: Worker) => {
      if (next < jobs.length) w.postMessage(jobs[next++]);
      else {
        w.postMessage(null);
        if (--live === 0) resolve();
      }
    };
    for (let i = 0; i < Math.min(threads, jobs.length); i++) {
      const w = new Worker(file, { workerData: i });
      live++;
      w.on('message', (d: Done) => {
        results.push(d);
        if (results.length % 20 === 0) console.log(`  ${results.length} of ${jobs.length} runs done, ${((performance.now() - t0) / 60000).toFixed(1)} min`);
        feed(w);
      });
      w.on('error', reject);
      feed(w);
    }
  });
  void workerData;
  const out = join(dirname(file), 'companyscore-result');
  mkdirSync(out, { recursive: true });
  for (const world of worlds) {
    const by = Object.fromEntries(DECIDERS.map((k) => [k, seeds.map((s) => results.find((r) => r.world === world && r.kind === k && r.seed === s)!.detail)])) as Record<DeciderKind, ScoreDetail[]>;
    const c = compareDetails(base(world), seeds, by);
    console.log(`\n=== world: ${world} (simulated) ===`);
    console.log('\nHeadline, worst news first:');
    for (const l of c.headline) console.log(`  - ${l}`);
    console.log('\nRuns that broke a rule:', DECIDERS.map((k) => `${WAY_LABEL[k]} ${c.failedRuns[k]} of ${nSeeds}`).join('; '));
    const f = (x: { value: number | null; lo: number | null; hi: number | null }) => (x.value == null ? '—' : `${x.value.toFixed(x.value >= 100 ? 0 : 1)}${x.lo != null && x.hi != null ? ` [${x.lo.toFixed(x.lo >= 100 ? 0 : 1)}, ${x.hi.toFixed(x.hi >= 100 ? 0 : 1)}]` : ''}`);
    console.log('\nfigure | nobody | rules | agents propose | agents alone | verdict propose, alone (against rules)');
    for (const r of c.rows) console.log(`${r.figure} | ${DECIDERS.map((k) => f(r.by[k])).join(' | ')} | ${r.verdict['agents-propose']}, ${r.verdict['agents-alone']}`);
    const ms = (k: DeciderKind) => results.filter((r) => r.world === world && r.kind === k).map((r) => r.ms);
    console.log(`\nSeconds a run, run and score, median: ${DECIDERS.map((k) => { const s = ms(k).sort((a, b) => a - b); return `${WAY_LABEL[k]} ${(s[Math.floor(s.length / 2)] / 1000).toFixed(0)}`; }).join('; ')}`);
    writeFileSync(join(out, `${world}.json`), JSON.stringify(c, null, 1));
  }
  console.log(`\nWall time: ${((performance.now() - t0) / 60000).toFixed(1)} min. Results also in node_modules/.cache/checks/companyscore-result/.`);
}
