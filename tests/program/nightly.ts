// The nightly test program (#519): `pnpm test:program`, run each night by .github/workflows/test-program.yml.
//
// 1. The synthetic 4PL harness (tests/synth) over fixed regression seeds, generated for a fixed moment so the
//    data never changes and any change in a figure is a change in the code, and over fresh seeds made from the date.
// 2. The AI-assisted suites (aisuites.ts) on a free OpenRouter model, within a hard cap on requests, when
//    OPENROUTER_API_KEY is set and TP_AI is not "off".
// 3. Writes tests/program/out/night.json, the scorecard entry: scripts/scorecard.mjs adds it to the history and
//    writes the job summary.
//
//   TP_FRESH=3           fresh businesses tonight            TP_REG_SEEDS=1,7,11   regression seeds
//   TP_SCALE=1           volume of each business              TP_AI=on|off
//   TP_BUDGET=100        most OpenRouter requests tonight     TP_MODEL=<id>         model to ask first
//   TP_SUITES=a,b        only these AI suites (for a manual run)
//
// Everything is invented (Meridian Chain Partners). Run pages of a public repository are public.
import { mkdirSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { buildSynth4pl } from '../synth/synth4pl';
import { evaluate, type Score, type Status } from '../synth/evaluate';
import { context, runSuites, type SuiteResult } from './aisuites';
import { openRouter, modelsUsed, type CallRecord } from './openrouter';
import { shareFor } from './budget';

/** The moment the regression businesses are generated for. Changing it, the seeds or the scale starts a new baseline. */
export const REG_NOW = Date.UTC(2026, 11, 19, 6, 30);
const D = 864e5;

const env = (k: string, d: string) => (process.env[k] ?? '').trim() || d;
const regSeeds = env('TP_REG_SEEDS', '1,7,11').split(',').map(Number).filter((n) => Number.isFinite(n));
/** A whole number from the environment, kept between lo and hi; anything unreadable gives the default. */
const int = (k: string, d: number, lo: number, hi: number) => {
  const v = Math.floor(Number(env(k, String(d))));
  return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d;
};
const fresh = int('TP_FRESH', 3, 0, 10);
const scale = Math.max(0.1, Math.min(4, Number(env('TP_SCALE', '1')) || 1));
// free models allow this key 1,000 requests a day (it has bought credit): a run never takes more than 200, and 100
// by default, which leaves most of the day for other testing
const budget = int('TP_BUDGET', 100, 0, 200);
const model = env('TP_MODEL', 'z-ai/glm-5.3:free');
const aiOn = env('TP_AI', 'on') !== 'off' && !!process.env.OPENROUTER_API_KEY;
const only = env('TP_SUITES', '').split(',').map((x) => x.trim()).filter(Boolean);
const startedAt = Date.now();
const nightNo = Math.floor(startedAt / D);
const freshNow = Math.floor(startedAt / 3600_000) * 3600_000;
const freshSeeds = Array.from({ length: fresh }, (_, i) => 100_000 + (nightNo % 50_000) * 10 + i);

export interface AreaAgg {
  area: string;
  status: Partial<Record<Status, number>>;
  caught: number;
  missed: number;
  falseAlarms: number;
  clean: number;
  ms: number;
  /** the first run's note, cut short */
  note: string;
}
function pool(scores: Score[]): { areas: AreaAgg[]; byKind: Record<string, { caught: number; missed: number }>; timings: Record<string, number> } {
  const names = [...new Set(scores.flatMap((s) => s.areas.map((a) => a.area)))];
  const areas = names.map((area) => {
    const rs = scores.map((s) => s.areas.find((a) => a.area === area)).filter((a): a is NonNullable<typeof a> => !!a);
    const status: Partial<Record<Status, number>> = {};
    for (const r of rs) status[r.status] = (status[r.status] ?? 0) + 1;
    const sum = (f: (r: (typeof rs)[number]) => number | undefined) => rs.reduce((t, r) => t + (f(r) ?? 0), 0);
    return { area, status, caught: sum((r) => r.caught), missed: sum((r) => r.missed), falseAlarms: sum((r) => r.falseAlarms), clean: sum((r) => r.cleanChecked), ms: Math.round(sum((r) => r.ms) / Math.max(1, rs.length)), note: (rs[0]?.note ?? '').slice(0, 300) };
  });
  const byKind: Record<string, { caught: number; missed: number }> = {};
  for (const s of scores) for (const [k, v] of Object.entries(s.byKind)) {
    const b = (byKind[k] ??= { caught: 0, missed: 0 });
    b.caught += v.caught;
    b.missed += v.missed;
  }
  const timings: Record<string, number> = {};
  for (const k of [...new Set(scores.flatMap((s) => Object.keys(s.timings)))]) {
    const v = scores.map((s) => s.timings[k]).filter((x) => x != null).sort((a, b) => a - b);
    timings[k] = v[Math.floor(v.length / 2)];
  }
  return { areas, byKind, timings };
}

function runSeeds(seeds: number[], now: number) {
  const scores: Score[] = [];
  const t = performance.now();
  for (const seed of seeds) {
    scores.push(evaluate(buildSynth4pl({ seed, now, scale }), seed));
    process.stdout.write(`  seed ${seed} done\n`);
  }
  return { seeds, now, scale, ms: Math.round(performance.now() - t), shipments: Math.round(scores.reduce((a, s) => a + s.counts.shipments, 0) / Math.max(1, scores.length)), ...pool(scores) };
}

const commit = (() => {
  try {
    return process.env.GITHUB_SHA ?? execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'unknown';
  }
})();

console.log(`Regression businesses: seeds ${regSeeds.join(', ')} for ${new Date(REG_NOW).toISOString()}, scale ${scale}`);
const regression = runSeeds(regSeeds, REG_NOW);
console.log(`Fresh businesses: seeds ${freshSeeds.join(', ') || 'none'} for ${new Date(freshNow).toISOString()}`);
const freshRun = runSeeds(freshSeeds, freshNow);

// ---- the AI-assisted part ----
let suites: SuiteResult[] = [];
let calls: CallRecord[] = [];
let stopped: string | undefined;
let aiNote = aiOn ? '' : process.env.OPENROUTER_API_KEY ? 'switched off for this run' : 'no OPENROUTER_API_KEY, so the AI suites did not run';
if (aiOn) {
  const seed = freshSeeds[0] ?? regSeeds[0];
  const s = buildSynth4pl({ seed, now: freshSeeds.length ? freshNow : REG_NOW, scale: 0.5 });
  // cut to what is left of the testing jobs' daily share (budget.ts); with nothing left the suites are skipped, not failed
  const share = await shareFor(process.env.OPENROUTER_API_KEY!, budget);
  const client = openRouter({ key: process.env.OPENROUTER_API_KEY!, model, maxCalls: share.budget });
  console.log(`AI suites on seed ${seed}, at most ${share.budget} requests (${share.note}), asking ${model} first`);
  suites = await runSuites(client, context(s), nightNo, only);
  calls = client.calls;
  stopped = client.stopped() ?? (share.budget < budget ? share.note : undefined);
  aiNote = `seed ${seed}, scale 0.5; ${share.note}`;
}

const night = {
  version: 1,
  date: new Date(startedAt).toISOString().slice(0, 10),
  ranAt: new Date(startedAt).toISOString(),
  runId: process.env.GITHUB_RUN_ID ?? `local-${startedAt}`,
  runUrl: process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : undefined,
  event: process.env.GITHUB_EVENT_NAME ?? 'local',
  commit,
  regression: { ...regression, key: `${regSeeds.join(',')}@${REG_NOW}x${scale}` },
  fresh: freshRun,
  ai: {
    ran: aiOn,
    note: aiNote,
    requested: model,
    budget,
    used: calls.length,
    stopped,
    models: modelsUsed(calls),
    empty: calls.filter((c) => c.empty).length,
    failed: calls.filter((c) => c.status !== 200).length,
    calls: calls.map(({ suite, purpose, requested, model: m, status, ms, empty, tokensIn, tokensOut }) => ({ suite, purpose, requested, model: m, status, ms, empty, tokensIn, tokensOut })),
    suites,
  },
  totalMs: Date.now() - startedAt,
};

const out = new URL(`file://${process.cwd()}/tests/program/out/`);
mkdirSync(out, { recursive: true });
writeFileSync(new URL('night.json', out), JSON.stringify(night, null, 1));
console.log(`\nWrote tests/program/out/night.json (${Math.round(night.totalMs / 1000)} s). OpenRouter requests: ${calls.length} of ${budget}${stopped ? `, stopped: ${stopped}` : ''}.`);
