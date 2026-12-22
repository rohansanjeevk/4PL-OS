// Weekly format mining: `pnpm test:mining`, run each week by .github/workflows/format-mining.yml.
//
// 1. For every sheet kind the OS imports, a free model proposes header rows in the voices of different senders
//    (mine.ts), and the OS's header guess is scored against what each header was meant to be.
// 2. With what is left, the existing "messier shipping documents" suite runs again on other documents, so fields the
//    document reader loses in other layouts are listed too.
// 3. Carrier status messages in Indian languages (languages.ts, #735): up to TP_LANG requests, scored on the rule
//    reader as leads.
// 4. Writes tests/program/out/mining.json and issue.md; the workflow files issue.md when anything was missed.
//
//   TP_BUDGET=200   most OpenRouter requests this run (300 at most; cut to the testing jobs' daily share, budget.ts)
//   TP_LANG=12      of those, most for the Indian-language messages (40 at most)
//   TP_MODEL=<id>   model to ask first          TP_MINUTES=240   stop starting requests after this long
//
// Everything sent is invented: sheet field names, and documents from the synthetic business (Meridian Chain Partners).
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { buildSynth4pl } from '../synth/synth4pl';
import { context, runSuites } from './aisuites';
import { openRouter, modelsUsed } from './openrouter';
import { shareFor } from './budget';
import { languagesMarkdown, runLanguages, type LanguageResult } from './languages';
import { KINDS, STYLES, headerPrompt, miningMarkdown, parseVariants, scoreVariant, tally, type Finding } from './mine';

const env = (k: string, d: string) => (process.env[k] ?? '').trim() || d;
const int = (k: string, d: number, lo: number, hi: number) => {
  const v = Math.floor(Number(env(k, String(d))));
  return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d;
};
const want = int('TP_BUDGET', 200, 0, 300);
const model = env('TP_MODEL', 'z-ai/glm-5.3:free');
const deadline = Date.now() + int('TP_MINUTES', 240, 5, 330) * 60_000;
const week = Math.floor(Date.now() / (7 * 864e5));
const date = new Date().toISOString().slice(0, 10);
const runUrl = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : undefined;
const outDir = new URL(`file://${process.cwd()}/tests/program/out/`);
mkdirSync(outDir, { recursive: true });
const summary = (t: string) => process.env.GITHUB_STEP_SUMMARY && appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${t}\n`);
const output = (k: string, v: string) => process.env.GITHUB_OUTPUT && appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`);

function finish(result: Record<string, unknown>, md?: string) {
  writeFileSync(new URL('mining.json', outDir), JSON.stringify(result, null, 1));
  if (md) writeFileSync(new URL('issue.md', outDir), md);
  output('found', md ? 'true' : 'false');
}

const key = process.env.OPENROUTER_API_KEY ?? '';
if (!key) {
  console.log('No OPENROUTER_API_KEY: nothing to mine.');
  summary('### Format mining\n\nSkipped: no OpenRouter key.');
  finish({ date, skipped: 'no key' });
  process.exit(0);
}
const share = await shareFor(key, want);
console.log(`Format mining: ${share.budget} requests (${share.note}).`);
if (share.budget < 1) {
  summary(`### Format mining\n\nSkipped: ${share.note}.`);
  finish({ date, skipped: share.note });
  process.exit(0);
}

const client = openRouter({ key, model, maxCalls: share.budget });
const findings: Finding[] = [];
let rows = 0,
  headers = 0,
  right = 0;

// 1. header rows: about two thirds of the budget, the same number of rounds for every kind
const rounds = Math.max(1, Math.min(STYLES.length, Math.floor((share.budget * 0.7) / KINDS.length)));
outer: for (let r = 0; r < rounds; r++) {
  for (const kind of KINDS) {
    if (client.stopped() || client.left() < 1 || Date.now() > deadline) break outer;
    const reply = await client.text(headerPrompt(kind, r + week), { suite: `mining.${kind}`, purpose: `header rows, round ${r + 1}`, maxTokens: 2500 });
    if (reply == null) continue;
    for (const v of parseVariants(reply, kind)) {
      const s = scoreVariant(kind, v);
      rows++;
      headers += s.headers;
      right += s.right;
      findings.push(...s.findings);
    }
  }
}

const synth = buildSynth4pl({ seed: 100_000 + (week % 50_000) * 10, now: Math.floor(Date.now() / 3600_000) * 3600_000, scale: 0.5 });
const ctx = context(synth);

// 2. carrier status messages in Indian languages, before the documents so they always get their share
let languages: LanguageResult[] = [];
const langBudget = int('TP_LANG', 12, 0, 40);
if (langBudget > 0 && client.left() >= 1 && !client.stopped() && Date.now() < deadline) languages = await runLanguages(client, ctx, week * 11, langBudget, deadline);
const langMd = languagesMarkdown(languages);
const langMissed = languages.some((l) => l.misses.length);

// 3. documents in other layouts, with what is left (at most 20 more requests)
const docs: string[] = [];
const lost: Record<string, number> = {};
let docRuns = 0;
for (let i = 0; i < 20 && client.left() >= 1 && !client.stopped() && Date.now() < deadline; i++) {
  const [res] = await runSuites(client, ctx, week * 5 + i, ['docs.messy']);
  if (!res || res.skipped) continue;
  docRuns++;
  for (const n of res.notes) {
    const m = /^Fields lost: (.*)$/.exec(n);
    if (m) for (const part of m[1].split(', ')) {
      const [f, c] = part.split(' ');
      lost[f] = (lost[f] ?? 0) + (Number(c) || 0);
    }
  }
}
if (docRuns) docs.push(Object.keys(lost).length ? `In ${docRuns} rewrites of three documents each, the reader lost: ${Object.entries(lost).sort((a, b) => b[1] - a[1]).map(([f, c]) => `${f} ${c}×`).join(', ')}.` : `In ${docRuns} rewrites of three documents each, no field was lost.`);

const tallies = tally(findings);
const md = miningMarkdown({ date, runUrl, rows, headers, right, tallies, docs, languages: langMd, used: client.used(), budget: share.budget, note: share.note });
summary(`### Format mining\n\n${md}`);
console.log(`\n${rows} header rows, ${right} of ${headers} headers mapped right, ${findings.length} findings; ${client.used()} requests${client.stopped() ? ` (stopped: ${client.stopped()})` : ''}.`);
finish(
  {
    date,
    runUrl,
    budget: share.budget,
    note: share.note,
    used: client.used(),
    stopped: client.stopped(),
    models: modelsUsed(client.calls),
    rows,
    headers,
    right,
    findings,
    docs,
    languages,
  },
  findings.length || Object.keys(lost).length || langMissed ? md : undefined,
);
