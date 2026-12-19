// The nightly test program's scorecard (#519): adds a night (tests/program/out/night.json) to the history, works out
// what got worse, and writes the Markdown pages. Plain Node with no dependencies, so the workflow's scorecard job
// needs no install. The pure functions are tested in tests/logic/scorecardtest.ts.
//
//   node scripts/scorecard.mjs <night.json> <scorecard dir> [<out dir>]
//
// In <scorecard dir> (the `scorecard` branch): history.jsonl (one compact line per run), latest.json (the last
// run in full) and SCORECARD.md. In <out dir> (default: next to night.json): regressions.json and issue.md. Appends
// the night's summary to $GITHUB_STEP_SUMMARY and writes `regressed=true|false` to $GITHUB_OUTPUT.
import { mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// ---------- thresholds ----------
export const LIMITS = {
  /** regression businesses are fixed data: a catch rate this much lower, with more items missed, is a regression */
  regCatchDrop: 0.02,
  /** ... and a wrong-alarm rate this much higher, with more wrong alarms */
  regFalseRise: 0.01,
  /** fresh businesses vary: compared with the median of the last nights, once there are this many */
  freshMinNights: 3,
  freshWindow: 14,
  freshCatchWarn: 0.05,
  freshCatchIssue: 0.1,
  freshFalseWarn: 0.03,
  /** a step this many times slower than its usual median, and over the floor, is worth a look */
  slowFactor: 3,
  slowFloorMs: 250,
  /** AI suites: a rate this much under the median of the last nights (with enough items) is a warning */
  aiDrop: 0.25,
  aiMinN: 4,
  aiWindow: 7,
};
const STATUS_RANK = { works: 0, partly: 1, broken: 2, 'not run': 3 };

export const rate = (k, n) => (n ? k / n : null);
const pct = (x) => (x == null ? '–' : `${(100 * x).toFixed(x > 0 && x < 0.1 ? 1 : 0)}%`);
const median = (xs) => {
  const v = xs.filter((x) => x != null && Number.isFinite(x)).sort((a, b) => a - b);
  return v.length ? (v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2) : null;
};
/** Text safe for a Markdown table and an issue: no mentions, markup or table breaks. */
export const safe = (t, n = 200) => String(t ?? '').replace(/[@`<>|\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const worst = (status) => Object.keys(status ?? {}).sort((a, b) => (STATUS_RANK[b] ?? 9) - (STATUS_RANK[a] ?? 9))[0] ?? 'not run';
const BARS = '▁▂▃▄▅▆▇█';
/** A row of bars, one per night, for rates from 0 to 1 (a gap where a night has none). */
export const spark = (xs) => xs.map((x) => (x == null ? '·' : BARS[Math.max(0, Math.min(7, Math.round(x * 7)))])).join('');

// ---------- the compact line kept for each night ----------
const areasOf = (run) => Object.fromEntries((run?.areas ?? []).map((a) => [a.area, { c: a.caught, m: a.missed, f: a.falseAlarms, n: a.clean, st: worst(a.status) }]));
export function compact(night) {
  return {
    v: 1,
    date: night.date,
    ranAt: night.ranAt,
    runId: String(night.runId),
    runUrl: night.runUrl,
    event: night.event,
    commit: night.commit,
    reg: { key: night.regression?.key, areas: areasOf(night.regression), timings: night.regression?.timings ?? {}, ms: night.regression?.ms },
    fresh: { seeds: night.fresh?.seeds ?? [], areas: areasOf(night.fresh), timings: night.fresh?.timings ?? {} },
    ai: {
      ran: !!night.ai?.ran,
      requested: night.ai?.requested,
      used: night.ai?.used ?? 0,
      budget: night.ai?.budget ?? 0,
      stopped: night.ai?.stopped,
      models: night.ai?.models ?? [],
      suites: Object.fromEntries(
        (night.ai?.suites ?? []).map((s) => [s.suite, { title: s.title, workflow: s.workflow, skipped: s.skipped, ms: s.ms, calls: s.calls, models: s.models, metrics: Object.fromEntries(s.metrics.map((m) => [m.key, { label: m.label, k: m.k, n: m.n, better: m.better, ...(m.hard ? { hard: true } : {}) }])) }]),
      ),
    },
  };
}

export function parseHistory(text) {
  return String(text ?? '')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

// ---------- what got worse ----------
/**
 * Compare a compact night with the history before it. `issue` items open (or add to) a GitHub issue; `warn` items
 * show in the summary and the scorecard only.
 */
export function regressions(n, history) {
  const out = [];
  const prior = history.filter((h) => h.runId !== n.runId);
  // 1. regression businesses: the same data each night, so compare with the last run on the same baseline
  const base = [...prior].reverse().find((h) => h.reg?.key === n.reg?.key);
  if (!base) out.push({ level: 'note', part: 'Regression businesses', what: 'First run on this baseline, so nothing to compare with yet.' });
  else {
    for (const [area, b] of Object.entries(base.reg.areas)) {
      const a = n.reg.areas[area];
      if (!a) {
        out.push({ level: 'issue', part: area, what: 'This workflow is no longer scored (it may have been renamed or the harness lost it).' });
        continue;
      }
      if ((STATUS_RANK[a.st] ?? 9) > (STATUS_RANK[b.st] ?? 9)) out.push({ level: 'issue', part: area, what: `Status went from ${b.st} to ${a.st} on the fixed businesses.` });
      const ca = rate(a.c, a.c + a.m),
        cb = rate(b.c, b.c + b.m);
      if (ca != null && cb != null && cb - ca >= LIMITS.regCatchDrop && a.m > b.m) out.push({ level: 'issue', part: area, what: `Caught ${a.c} of ${a.c + a.m} (${pct(ca)}), was ${b.c} of ${b.c + b.m} (${pct(cb)}) on the same data.` });
      const fa = rate(a.f, a.n),
        fb = rate(b.f, b.n);
      if (fa != null && fb != null && fa - fb >= LIMITS.regFalseRise && a.f > b.f) out.push({ level: 'issue', part: area, what: `Wrong alarms on ${a.f} of ${a.n} clean items (${pct(fa)}), was ${b.f} of ${b.n} (${pct(fb)}) on the same data.` });
    }
  }
  // 2. fresh businesses: against the median of recent nights
  const recent = prior.filter((h) => Object.keys(h.fresh?.areas ?? {}).length).slice(-LIMITS.freshWindow);
  if (recent.length >= LIMITS.freshMinNights) {
    for (const [area, a] of Object.entries(n.fresh?.areas ?? {})) {
      const ca = rate(a.c, a.c + a.m);
      const mc = median(recent.map((h) => h.fresh.areas[area]).filter(Boolean).map((x) => rate(x.c, x.c + x.m)));
      if (ca != null && mc != null && mc - ca >= LIMITS.freshCatchWarn) out.push({ level: mc - ca >= LIMITS.freshCatchIssue ? 'issue' : 'warn', part: area, what: `Fresh businesses: caught ${pct(ca)} tonight against a usual ${pct(mc)} (median of ${recent.length} nights).` });
      const fa = rate(a.f, a.n);
      const mf = median(recent.map((h) => h.fresh.areas[area]).filter(Boolean).map((x) => rate(x.f, x.n)));
      if (fa != null && mf != null && fa - mf >= LIMITS.freshFalseWarn) out.push({ level: 'warn', part: area, what: `Fresh businesses: wrong alarms on ${pct(fa)} of clean items tonight against a usual ${pct(mf)}.` });
    }
  }
  // 3. timings
  const tRecent = prior.slice(-LIMITS.aiWindow);
  if (tRecent.length >= LIMITS.freshMinNights)
    for (const [step, ms] of Object.entries(n.reg?.timings ?? {})) {
      const usual = median(tRecent.map((h) => h.reg?.timings?.[step]));
      if (usual != null && ms > LIMITS.slowFloorMs && ms > usual * LIMITS.slowFactor) out.push({ level: 'warn', part: `Timing: ${step}`, what: `${Math.round(ms)} ms tonight, usually ${Math.round(usual)} ms.` });
    }
  // 4. AI suites: code protections at once; model-side rates against recent nights
  for (const [suite, s] of Object.entries(n.ai?.suites ?? {})) {
    const past = prior.filter((h) => h.ai?.suites?.[suite] && !h.ai.suites[suite].skipped).slice(-LIMITS.aiWindow);
    if (s.skipped) {
      if (past.length) out.push({ level: 'warn', part: s.title ?? suite, what: `Skipped tonight: ${safe(s.skipped, 120)}.` });
      continue;
    }
    for (const [key, m] of Object.entries(s.metrics ?? {})) {
      const r = rate(m.k, m.n);
      if (r == null) continue;
      if (m.hard && r < 1) {
        out.push({ level: 'issue', part: s.title ?? suite, what: `A protection the code enforces failed: ${safe(m.label, 120)}, ${m.k} of ${m.n}.` });
        continue;
      }
      if (past.length < LIMITS.freshMinNights || m.n < LIMITS.aiMinN) continue;
      const usual = median(past.map((h) => h.ai.suites[suite].metrics?.[key]).filter((x) => x && x.n).map((x) => rate(x.k, x.n)));
      if (usual == null) continue;
      const worse = m.better === 'low' ? r - usual : usual - r;
      if (worse >= LIMITS.aiDrop) out.push({ level: 'warn', part: s.title ?? suite, what: `${safe(m.label, 120)}: ${pct(r)} tonight against a usual ${pct(usual)} (the model varies, so this is a warning).` });
    }
  }
  return out;
}

// ---------- pages ----------
const shortSha = (s) => String(s ?? '').slice(0, 7);
const commitLink = (h) => (h.commit && h.commit !== 'unknown' ? `[${shortSha(h.commit)}](https://github.com/rohansanjeevk/4PL-OS/commit/${h.commit})` : '–');
const catchCell = (a) => (a && a.c + a.m ? `${a.c} of ${a.c + a.m} (${pct(rate(a.c, a.c + a.m))})` : '–');
const falseCell = (a) => (a && a.n ? `${a.f} of ${a.n} (${pct(rate(a.f, a.n))})` : '–');
const overall = (areas) => {
  const v = Object.values(areas ?? {});
  const c = v.reduce((t, a) => t + a.c, 0),
    m = v.reduce((t, a) => t + a.m, 0),
    f = v.reduce((t, a) => t + a.f, 0),
    n = v.reduce((t, a) => t + a.n, 0);
  return { c, m, f, n };
};
const regLines = (regs) => {
  const shown = regs.filter((r) => r.level !== 'note');
  if (!shown.length) return [regs.some((r) => r.level === 'note') ? `- ${regs.find((r) => r.level === 'note').what}` : '- Nothing got worse.'];
  return shown.map((r) => `- ${r.level === 'issue' ? '**Regression**' : 'Warning'}, ${safe(r.part, 80)}: ${safe(r.what, 300)}`);
};

function areaTable(title, areas, history, pick) {
  const lines = [`## ${title}`, '', '| Workflow | Status | Caught | Wrong alarms | Catch rate, recent nights |', '|---|---|---|---|---|'];
  for (const [area, a] of Object.entries(areas)) {
    const trend = spark(history.slice(-LIMITS.freshWindow).map((h) => pick(h)?.[area]).map((x) => (x && x.c + x.m ? rate(x.c, x.c + x.m) : null)));
    lines.push(`| ${safe(area, 70)} | ${a.st} | ${catchCell(a)} | ${falseCell(a)} | ${trend} |`);
  }
  return lines;
}

function aiTable(n, history) {
  const lines = ['| Suite | Measure | Tonight | Usual (median of recent nights) |', '|---|---|---|---|'];
  for (const [suite, s] of Object.entries(n.ai.suites)) {
    if (s.skipped) {
      lines.push(`| ${safe(s.title ?? suite, 60)} | skipped | ${safe(s.skipped, 80)} | |`);
      continue;
    }
    for (const [key, m] of Object.entries(s.metrics)) {
      const usual = median(history.filter((h) => h.runId !== n.runId).slice(-LIMITS.aiWindow).map((h) => h.ai?.suites?.[suite]?.metrics?.[key]).filter((x) => x && x.n).map((x) => rate(x.k, x.n)));
      lines.push(`| ${safe(s.title ?? suite, 60)} | ${safe(m.label, 90)}${m.hard ? ' (code check)' : ''} | ${m.n ? `${m.k} of ${m.n} (${pct(rate(m.k, m.n))})` : '–'} | ${pct(usual)} |`);
    }
  }
  return lines;
}

/** The night's job summary. `full` is the night as nightly.ts wrote it (for notes); `n` its compact line. */
export function nightMarkdown(full, n, regs, history) {
  const lines = [`# Nightly test program, ${n.date}`, '', 'Synthetic data only: an invented 4PL (Meridian Chain Partners). No real shipments, rates or companies.', ''];
  lines.push(`Commit ${commitLink(n)}. Regression businesses: seeds ${safe(String(n.reg.key ?? '').split('@')[0], 60)}. Fresh businesses: seeds ${n.fresh.seeds.join(', ') || 'none'}.`, '');
  lines.push('## What got worse', '', ...regLines(regs), '');
  lines.push(...areaTable('Regression businesses (fixed data)', n.reg.areas, [...history, n], (h) => h.reg?.areas), '');
  if (Object.keys(n.fresh.areas).length) lines.push(...areaTable('Fresh businesses (new data tonight)', n.fresh.areas, [...history, n], (h) => h.fresh?.areas), '');
  lines.push('## AI-assisted tests', '');
  if (!n.ai.ran) lines.push(`Not run: ${safe(full?.ai?.note ?? 'switched off', 160)}.`, '');
  else {
    lines.push(`Asked \`${safe(n.ai.requested, 60)}\` first. ${n.ai.used} of ${n.ai.budget} requests used${n.ai.stopped ? `, stopped because ${safe(n.ai.stopped, 120)}` : ''}. Answered by: ${n.ai.models.map((m) => `\`${safe(m.model, 60)}\` (${m.calls})`).join(', ') || 'no model'}.`, '');
    lines.push(...aiTable(n, history), '');
    const notes = (full?.ai?.suites ?? []).flatMap((s) => (s.notes ?? []).map((t) => `- ${safe(s.title, 60)}: ${safe(t, 300)}`));
    if (notes.length) lines.push('Notes:', '', ...notes, '');
  }
  lines.push('## Engine timings (ms, median of the regression businesses)', '', '| Step | Tonight |', '|---|---|', ...Object.entries(n.reg.timings).map(([k, v]) => `| ${safe(k, 40)} | ${v} |`));
  return lines.join('\n');
}

/** SCORECARD.md on the scorecard branch: the latest night and the trend. */
export function scorecardMarkdown(history, regs) {
  const n = history[history.length - 1];
  const lines = ['# 4PL OS nightly test scorecard', '', 'Written each night by the "Nightly test program" workflow (`.github/workflows/test-program.yml`, issue #519). Synthetic data only: an invented 4PL, Meridian Chain Partners. Figures from the regression businesses use the same data every night, so a change there is a change in the code.', ''];
  if (!n) return lines.join('\n');
  lines.push(`Last run ${n.date} (${n.event}), commit ${commitLink(n)}${n.runUrl ? `, [run log](${n.runUrl})` : ''}.`, '');
  lines.push('## What got worse in the last run', '', ...regLines(regs), '');
  lines.push(...areaTable('Regression businesses (fixed data)', n.reg.areas, history, (h) => h.reg?.areas), '');
  if (Object.keys(n.fresh.areas).length) lines.push(...areaTable('Fresh businesses (new data each night)', n.fresh.areas, history, (h) => h.fresh?.areas), '');
  lines.push('## AI-assisted tests in the last run', '');
  lines.push(n.ai.ran ? `Models: ${n.ai.models.map((m) => `\`${safe(m.model, 60)}\` (${m.calls})`).join(', ') || 'none answered'}; ${n.ai.used} of ${n.ai.budget} requests.` : 'Not run.', '');
  if (n.ai.ran) lines.push(...aiTable(n, history), '');
  lines.push('## Night by night', '', '| Date | Commit | Fixed data: caught | Fixed data: wrong alarms | Fresh data: caught | AI requests | Model |', '|---|---|---|---|---|---|---|');
  for (const h of [...history].reverse().slice(0, 30)) {
    const r = overall(h.reg?.areas),
      f = overall(h.fresh?.areas);
    lines.push(`| ${h.date} | ${commitLink(h)} | ${pct(rate(r.c, r.c + r.m))} | ${pct(rate(r.f, r.n))} | ${pct(rate(f.c, f.c + f.m))} | ${h.ai?.ran ? `${h.ai.used} of ${h.ai.budget}` : 'off'} | ${safe(h.ai?.models?.[0]?.model ?? '–', 50)} |`);
  }
  lines.push('', 'The full history is `history.jsonl` on this branch, one line per run; `latest.json` is the last run in full.');
  return lines.join('\n');
}

/** The body of the issue (or comment) for regressions. Only the OS's own figures and fixed wording: no model text. */
export function issueMarkdown(n, regs) {
  const issues = regs.filter((r) => r.level === 'issue');
  return [
    `The nightly test program found ${issues.length === 1 ? 'something' : `${issues.length} things`} worse on ${n.date} (commit ${commitLink(n)}).`,
    '',
    ...issues.map((r) => `- ${safe(r.part, 80)}: ${safe(r.what, 300)}`),
    '',
    `${n.runUrl ? `[Run log](${n.runUrl}) · ` : ''}[Scorecard](https://github.com/rohansanjeevk/4PL-OS/blob/scorecard/SCORECARD.md). Synthetic data only.`,
    '',
    'A regression on the fixed businesses comes from a code change since the last run. A failed code check means a protection that should hold whatever the model says did not. Security scanning is #487; this issue is about behaviour the tests measure.',
    '',
    '_Opened by the Nightly test program workflow (issue #519)._',
  ].join('\n');
}

// ---------- the command ----------
function main() {
  const [nightPath, dir, outArg] = process.argv.slice(2);
  if (!nightPath || !dir) {
    console.error('Usage: node scripts/scorecard.mjs <night.json> <scorecard dir> [<out dir>]');
    process.exit(2);
  }
  const full = JSON.parse(readFileSync(nightPath, 'utf8'));
  const n = compact(full);
  mkdirSync(dir, { recursive: true });
  const histPath = join(dir, 'history.jsonl');
  let text = '';
  try {
    text = readFileSync(histPath, 'utf8');
  } catch (e) {
    if (e?.code !== 'ENOENT') throw e; // the first night: no history yet
  }
  const history = parseHistory(text).filter((h) => h.runId !== n.runId);
  const regs = regressions(n, history);
  const all = [...history, n];
  writeFileSync(histPath, all.map((h) => JSON.stringify(h)).join('\n') + '\n');
  writeFileSync(join(dir, 'latest.json'), JSON.stringify(full, null, 1));
  const page = scorecardMarkdown(all, regs) + '\n';
  writeFileSync(join(dir, 'SCORECARD.md'), page);
  writeFileSync(join(dir, 'README.md'), page); // the branch's front page on GitHub
  const out = outArg ?? dirname(nightPath);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'regressions.json'), JSON.stringify(regs, null, 1));
  const regressed = regs.some((r) => r.level === 'issue');
  writeFileSync(join(out, 'issue.md'), regressed ? issueMarkdown(n, regs) : '');
  const md = nightMarkdown(full, n, regs, history);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n');
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `regressed=${regressed}\n`);
  console.log(md);
}

// run as a command only, not when a test bundles these functions
if (/[\\/]scorecard\.mjs$/.test(process.argv[1] ?? '') && fileURLToPath(import.meta.url) === process.argv[1]) main();
