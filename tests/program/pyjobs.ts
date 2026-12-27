// The Python jobs' sandbox run (#448): builds the jobs' input from the simulator, or checks what they wrote.
//   node scripts/test-program.mjs pyjobs input [out.json]     sandbox input for jobs/python/run.py
//   node scripts/test-program.mjs pyjobs check input.json results.json
//   node scripts/test-program.mjs pyjobs payload input.json results.json out.json   what the workflow sends to the ingest function
// The input is simulated sandbox data (kernel/pyjobs.ts); nothing here reads or writes the live workspace, and no
// credential is used. The check is the same one an ingest function will run before writing anything.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { creationEvent, makePlan, script } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { World, DEFAULT_WORLD } from '../../src/kernel/world';
import { buildJobInput, checkJobResults, type JobInput } from '../../src/kernel/pyjobs';
import type { ShipmentState } from '../../src/kernel/types';

/** A fixed sandbox history: the same input every run, so results can be compared from night to night. */
export function sandboxInput(o: { shipments?: number; seed?: number; now?: number } = {}): JobInput {
  const now = o.now ?? Date.UTC(2026, 11, 21, 12);
  const world = new World(DEFAULT_WORLD);
  const ships: ShipmentState[] = [];
  for (let i = 0; i < (o.shipments ?? 2400); i++) {
    const { id, plan, createdAt } = makePlan(i, o.seed ?? 448, now, 200);
    const evs = [creationEvent(id, plan, createdAt), ...script(id, plan, [], world)].sort((a, b) => a.recordedAt - b.recordedAt);
    const s = project(evs, now).get(id);
    if (s) ships.push(s);
  }
  return buildJobInput(ships, { now, workspace: 'sandbox' });
}

const [mode, a, b] = process.argv.slice(2);
if (mode === 'input') {
  const out = a ?? 'jobs/out/input.json';
  const input = sandboxInput();
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(input));
  console.log(`${out}: ${input.series.length} series, ${input.log.length} milestones from ${Object.keys(input.planned).length} simulated shipments`);
} else if (mode === 'check') {
  const input = JSON.parse(readFileSync(a ?? 'jobs/out/input.json', 'utf8')) as JobInput;
  const r = checkJobResults(JSON.parse(readFileSync(b ?? 'jobs/out/results.json', 'utf8')), input);
  if (!r.ok) {
    console.error(`The job's results would be refused:\n${r.problems.map((p) => `  - ${p}`).join('\n')}`);
    process.exit(1);
  }
  const res = r.results!;
  console.log(`Results pass the ingest checks: ${res.forecasts.length} forecasts (${res.engines.forecast.join(', ')}), ${res.conformance.cases} shipments mined (${res.conformance.engine}), mean fitness ${res.conformance.meanFitness.toFixed(2)}, ${res.seconds.toFixed(1)} s`);
} else if (mode === 'payload') {
  // the ingest function needs the input's time and series to check the results, not the milestone log
  const input = JSON.parse(readFileSync(a ?? 'jobs/out/input.json', 'utf8')) as JobInput;
  const results = JSON.parse(readFileSync(b ?? 'jobs/out/results.json', 'utf8'));
  const out = process.argv[5] ?? 'jobs/out/payload.json';
  writeFileSync(out, JSON.stringify({ input: { now: input.now, workspace: input.workspace, series: input.series }, results }));
  console.log(`${out}: ${input.series.length} series and their results, ready for the ingest function`);
} else {
  console.error('Usage: pyjobs input [out.json] | pyjobs check input.json results.json | pyjobs payload input.json results.json out.json');
  process.exit(2);
}
