// The synthetic 4PL test (#477), many runs: `pnpm check synth4pl`.
//
// Each run generates a new invented business from its own seed (tests/synth/synth4pl.ts), runs the OS's engines
// over it with no AI (tests/synth/evaluate.ts) and scores every workflow. The runs are then pooled: catch rates
// with a 95% range, wrong-alarm rates, timings, and how the learned arrival-time model did on each business. A
// longer-history run shows whether the learning gets better with more data, and a bigger run times the engines
// at about four times the volume.
//
//   SYNTH_RUNS=10      how many businesses (seeds 1..N)
//   SYNTH_SCALE=1      volume multiplier for each
//   SYNTH_FIXTURE=1    also write tests/synth/out/local-store.json, the first business as the browser's local
//                      store for the browser walk-through (tests/browser/synth4pl.spec.ts)
//   SYNTH_NOW=<ms>     the moment the data is generated for (default: now, rounded to the hour)
//
// Writes tests/synth/out/report.json and report.md (not committed). Prints the summary.
import { mkdirSync, writeFileSync } from 'node:fs';
import { buildSynth4pl } from '../synth/synth4pl';
import { evaluate, type Score } from '../synth/evaluate';
import { wilson } from '../../src/kernel/metrics';

const runs = Number(process.env.SYNTH_RUNS ?? 10);
const scale = Number(process.env.SYNTH_SCALE ?? 1);
const now = Number(process.env.SYNTH_NOW ?? Math.floor(Date.now() / 3600_000) * 3600_000);
// relative to the repository (the check runner bundles this file elsewhere)
const out = new URL(`file://${process.cwd()}/tests/synth/out/`);
mkdirSync(out, { recursive: true });

const scores: Score[] = [];
let genMs = 0;
for (let seed = 1; seed <= runs; seed++) {
  const t = performance.now();
  const s = buildSynth4pl({ seed, now, scale });
  genMs += performance.now() - t;
  if (seed === 1 && process.env.SYNTH_FIXTURE) {
    // the browser's local store: one document per batch of 200 events, as the kernel writes them
    const docs: Record<string, unknown> = {};
    for (let i = 0; i < s.events.length; i += 200) docs[`events/bat_synth_${String(i / 200).padStart(4, '0')}`] = { kind: 'batch', source: 'sim', label: 'Synthetic 4PL test data (Meridian Chain Partners, invented)', events: s.events.slice(i, i + 200) };
    writeFileSync(new URL('local-store.json', out), JSON.stringify(docs));
    writeFileSync(new URL('fixture-meta.json', out), JSON.stringify({ now, seed, shipments: s.truth.shipments.length, events: s.events.length, invoices: s.invoices.length, refs: s.truth.shipments.slice(0, 5).map((x) => x.ref) }));
  }
  scores.push(evaluate(s, seed));
  process.stdout.write(`run ${seed}/${runs} done\r`);
}

// ---- pool the runs ----
const pct = (k: number, n: number) => (n ? `${((100 * k) / n).toFixed(1)}%` : 'n/a');
const range = (k: number, n: number) => {
  if (!n) return '';
  const [lo, hi] = wilson(k, n);
  return ` (${(lo * 100).toFixed(0)} to ${(hi * 100).toFixed(0)}%)`;
};
const areas = [...new Set(scores.flatMap((s) => s.areas.map((a) => a.area)))];
const lines: string[] = [];
const rows: Record<string, unknown>[] = [];
lines.push(`# Synthetic 4PL test: ${runs} businesses, scale ${scale}`, '', `Generated for ${new Date(now).toISOString()}. Each business about ${Math.round(scores.reduce((a, s) => a + s.counts.shipments, 0) / runs)} shipments, ${Math.round(scores.reduce((a, s) => a + s.counts.invoices, 0) / runs)} carrier invoices, ${Math.round(scores.reduce((a, s) => a + s.counts.planted, 0) / runs)} planted problems. Generation ${Math.round(genMs / runs)} ms a business.`, '');
lines.push('| Workflow | Status over the runs | Caught | Wrong alarms | Note from run 1 |', '|---|---|---|---|---|');
for (const area of areas) {
  const rs = scores.map((s) => s.areas.find((a) => a.area === area)!).filter(Boolean);
  const st = ['works', 'partly', 'broken', 'not run'].map((k) => [k, rs.filter((r) => r.status === k).length] as const).filter(([, n]) => n);
  const c = rs.reduce((a, r) => a + (r.caught ?? 0), 0);
  const m = rs.reduce((a, r) => a + (r.missed ?? 0), 0);
  const fa = rs.reduce((a, r) => a + (r.falseAlarms ?? 0), 0);
  const cl = rs.reduce((a, r) => a + (r.cleanChecked ?? 0), 0);
  rows.push({ area, status: Object.fromEntries(st), caught: c, missed: m, falseAlarms: fa, clean: cl });
  lines.push(`| ${area} | ${st.map(([k, n]) => `${k} ${n}`).join(', ')} | ${c + m ? `${c} of ${c + m}, ${pct(c, c + m)}${range(c, c + m)}` : '–'} | ${cl ? `${fa} of ${cl}, ${pct(fa, cl)}` : '–'} | ${rs[0].note.replace(/\|/g, '/').slice(0, 300)} |`);
}
lines.push('', '## Catch rate by planted problem', '', '| Problem | Caught | Rate |', '|---|---|---|');
const kinds = [...new Set(scores.flatMap((s) => Object.keys(s.byKind)))].sort();
for (const k of kinds) {
  const c = scores.reduce((a, s) => a + (s.byKind[k]?.caught ?? 0), 0);
  const m = scores.reduce((a, s) => a + (s.byKind[k]?.missed ?? 0), 0);
  lines.push(`| ${k} | ${c} of ${c + m} | ${pct(c, c + m)}${range(c, c + m)} |`);
}
lines.push('', '## Learning: the learned arrival-time model on each business', '');
for (const s of scores) {
  const d = s.areas.find((a) => a.area.startsWith('Learning'))?.detail as { l72?: { b: number; l: number; v: string }; l24?: { b: number; l: number; v: string }; better?: boolean } | undefined;
  if (d?.l72) lines.push(`- seed ${s.seed}: 3 days ahead ${d.l72.b?.toFixed(1)} h built-in vs ${d.l72.l?.toFixed(1)} h learned (${d.l72.v}); 1 day ahead ${d.l24!.b?.toFixed(1)} vs ${d.l24!.l?.toFixed(1)} h (${d.l24!.v}); ${d.better ? 'may replace' : 'would not replace'}`);
}

// ---- learning with more history: the same business over 3, 6 and 12 months ----
lines.push('', '## Learning with more history (seed 1)', '');
for (const days of [90, 183, 365]) {
  const s = buildSynth4pl({ seed: 1, now, scale, days });
  const sc = evaluate(s, 1);
  const a = sc.areas.find((x) => x.area.startsWith('Learning'))!;
  lines.push(`- ${days} days, ${sc.counts.shipments} shipments: ${a.note}`);
}

// ---- volume: about four times the shipments ----
lines.push('', '## Engine timings (ms)', '', '| Step | Scale 1, median of runs | Scale 4, seed 1 |', '|---|---|---|');
const big = evaluate(buildSynth4pl({ seed: 1, now, scale: 4 }), 1);
const med = (k: string) => {
  const v = scores.map((s) => s.timings[k]).filter((x) => x != null).sort((a, b) => a - b);
  return v.length ? v[Math.floor(v.length / 2)] : NaN;
};
for (const k of Object.keys(scores[0].timings)) lines.push(`| ${k} | ${med(k)} | ${big.timings[k] ?? ''} |`);
lines.push('', `Scale 4: ${big.counts.shipments} shipments, ${big.counts.events} events, ${big.counts.invoices} invoices.`);

const md = lines.join('\n');
writeFileSync(new URL('report.md', out), md);
writeFileSync(new URL('report.json', out), JSON.stringify({ runs, scale, now, rows, scores, big }, null, 1));
console.log(md);
