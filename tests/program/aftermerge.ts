// After-merge AI checks: `pnpm test:aftermerge`, run by .github/workflows/after-merge.yml on each push to `main`.
// Only the suites for the readers the merge touched run (merge.ts), up to three times over for steadier figures, and
// the result is compared with the nightly history, so a reader that got worse shows the same day.
//
//   TP_CHANGED=<paths, one a line>   files the merge changed (the workflow works them out)
//   TP_RANGE=<a..b>                  the commits checked, for the report
//   TP_SUITES=a,b                    run these suites whatever changed (a manual run)
//   TP_BUDGET=50                     most OpenRouter requests (100 at most; cut to the daily share, budget.ts)
//   TP_HISTORY=<history.jsonl>       the nightly scorecard history, when the workflow could fetch it
//   TP_MODEL=<id>  TP_MINUTES=40 (no suite starts after this long)
//
// Everything sent is invented (Meridian Chain Partners).
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { buildSynth4pl } from '../synth/synth4pl';
import { SUITES, context, runSuites, type SuiteResult } from './aisuites';
import { openRouter, modelsUsed } from './openrouter';
import { shareFor } from './budget';
import { ALL_SUITES, compareToHistory, mergeMarkdown, suitesFor } from './merge';
import { parseHistory } from '../../scripts/scorecard.mjs';

const env = (k: string, d: string) => (process.env[k] ?? '').trim() || d;
const int = (k: string, d: number, lo: number, hi: number) => {
  const v = Math.floor(Number(env(k, String(d))));
  return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d;
};
const changed = env('TP_CHANGED', '').split('\n').map((s) => s.trim()).filter(Boolean);
const forced = env('TP_SUITES', '').split(',').map((s) => s.trim()).filter((s) => ALL_SUITES.includes(s));
const suites = forced.length ? forced : suitesFor(changed);
const range = env('TP_RANGE', 'unknown');
const commit = env('GITHUB_SHA', 'unknown');
const want = int('TP_BUDGET', 50, 0, 100);
const model = env('TP_MODEL', 'z-ai/glm-5.3:free');
const deadline = Date.now() + int('TP_MINUTES', 40, 5, 50) * 60_000;
const runUrl = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : undefined;
const outDir = new URL(`file://${process.cwd()}/tests/program/out/`);
mkdirSync(outDir, { recursive: true });
const summary = (t: string) => process.env.GITHUB_STEP_SUMMARY && appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${t}\n`);
const output = (k: string, v: string) => process.env.GITHUB_OUTPUT && appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`);
const finish = (result: Record<string, unknown>, md?: string) => {
  writeFileSync(new URL('aftermerge.json', outDir), JSON.stringify(result, null, 1));
  if (md) writeFileSync(new URL('issue.md', outDir), md);
  output('found', md ? 'true' : 'false');
};

if (!suites.length) {
  console.log(`No reader changed in ${range} (${changed.length} files): nothing to check.`);
  summary(`### After-merge AI checks\n\nNo reader changed in ${range}, so no requests were made.`);
  finish({ range, changed: changed.length, suites: [] });
  process.exit(0);
}
const key = process.env.OPENROUTER_API_KEY ?? '';
if (!key) {
  summary('### After-merge AI checks\n\nSkipped: no OpenRouter key.');
  finish({ range, suites, skipped: 'no key' });
  process.exit(0);
}
const share = await shareFor(key, want);
console.log(`After-merge checks of ${suites.join(', ')}: ${share.budget} requests (${share.note}).`);
if (share.budget < 1) {
  summary(`### After-merge AI checks\n\nSkipped ${suites.join(', ')}: ${share.note}.`);
  finish({ range, suites, skipped: share.note });
  process.exit(0);
}

const client = openRouter({ key, model, maxCalls: share.budget });
const perRound = SUITES.filter((s) => suites.includes(s.suite)).reduce((a, s) => a + s.calls, 0);
const repeats = Math.max(1, Math.min(3, Math.floor(share.budget / Math.max(1, perRound))));
const night = Math.floor(Date.now() / 864e5);
const synth = buildSynth4pl({ seed: 100_000 + (night % 50_000) * 10, now: Math.floor(Date.now() / 3600_000) * 3600_000, scale: 0.5 });
const ctx = context(synth);
const results: SuiteResult[] = [];
// one suite at a time, so the time limit is checked before each one and the job ends well inside its 60 minutes
rounds: for (let i = 0; i < repeats; i++) {
  for (const s of suites) {
    if (client.stopped() || Date.now() > deadline) break rounds;
    results.push(...(await runSuites(client, ctx, night + i * 7, [s])));
  }
}

const hist = env('TP_HISTORY', '');
const history = hist && existsSync(hist) ? parseHistory(readFileSync(hist, 'utf8')) : [];
const findings = compareToHistory(results.filter((r) => !r.skipped), history);
const md = findings.length ? mergeMarkdown({ commit, range, runUrl, suites, findings, used: client.used(), budget: share.budget }) : undefined;
const table = results.map((r) => `| ${r.suite} | ${r.skipped ? `skipped: ${r.skipped}` : r.metrics.map((m) => `${m.label} ${m.k} of ${m.n}`).join('; ')} |`);
summary(['### After-merge AI checks', '', `Commits ${range}; suites ${suites.join(', ')}, ${repeats}× over; ${client.used()} of ${share.budget} requests (${share.note}). History: ${history.length} nights.`, '', '| Suite | Result |', '|---|---|', ...table, '', findings.length ? `${findings.length} finding(s); see the issue.` : 'Nothing worse than usual.'].join('\n'));
console.log(`${results.length} suite runs, ${findings.length} findings, ${client.used()} requests.`);
finish({ range, commit, suites, repeats, budget: share.budget, note: share.note, used: client.used(), stopped: client.stopped(), models: modelsUsed(client.calls), findings, results }, md);
