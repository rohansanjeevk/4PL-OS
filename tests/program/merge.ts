// After-merge checks (tests/program/aftermerge.ts): which AI suites a change to `main` needs, and whether their
// scores are worse than the nightly history. Pure, so tests/logic/aftermergetest.ts can check it without a network.
import type { SuiteResult } from './aisuites';
import type { NightLine } from '../../scripts/scorecard.mjs';

export const ALL_SUITES = ['imports.orders', 'imports.rates', 'docs.messy', 'status.emails', 'injection.intake', 'injection.contract', 'ask.os', 'judge.audit', 'judge.alerts'];

/** The readers each suite exercises (aisuites.ts imports): a change to one of these files runs the suite. */
const READERS: [RegExp, string[]][] = [
  [/^src\/kernel\/sheets\.ts$/, ['imports.orders', 'imports.rates']],
  [/^src\/kernel\/intake\.ts$/, ['imports.orders', 'imports.rates', 'status.emails', 'injection.intake']],
  [/^src\/kernel\/docread\.ts$/, ['docs.messy', 'status.emails', 'injection.intake']],
  [/^src\/kernel\/docs\.ts$/, ['docs.messy', 'injection.intake']],
  [/^src\/kernel\/(contract|locate)\.ts$/, ['injection.contract']],
  [/^src\/kernel\/ask\.ts$/, ['ask.os']],
  [/^src\/kernel\/(ai|aitasks)\.ts$/, ['status.emails', 'injection.intake', 'injection.contract', 'ask.os']],
  [/^src\/kernel\/audit\.ts$/, ['judge.audit']],
  [/^src\/kernel\/(rules|projector)\.ts$/, ['judge.alerts']],
  // the tests themselves
  [/^tests\/program\/(aisuites|openrouter|budget|merge|aftermerge)\.ts$/, ALL_SUITES],
];

/** The suites a set of changed paths needs, in the order the nightly program runs them. */
export function suitesFor(paths: string[]): string[] {
  const want = new Set<string>();
  for (const p of paths) for (const [re, suites] of READERS) if (re.test(p.trim())) suites.forEach((s) => want.add(s));
  return ALL_SUITES.filter((s) => want.has(s));
}

export interface Finding {
  suite: string;
  metric: string;
  level: 'issue' | 'warn';
  what: string;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const pct = (x: number) => `${Math.round(100 * x)}%`;

/**
 * Each metric of these results (repeats added together) against the last nights' same metric: a protection the code
 * enforces (`hard`) short of perfect is an issue; a rate `drop` or more worse than the median of at least three
 * earlier nights, on at least three items, is a warning.
 */
export function compareToHistory(results: SuiteResult[], history: NightLine[], drop = 0.25, window = 14): Finding[] {
  const sum = new Map<string, { suite: string; key: string; label: string; k: number; n: number; better: 'high' | 'low'; hard?: boolean }>();
  for (const r of results)
    for (const m of r.metrics) {
      const id = `${r.suite}|${m.key}`;
      const s = sum.get(id) ?? { suite: r.suite, key: m.key, label: m.label, k: 0, n: 0, better: m.better, hard: m.hard };
      s.k += m.k;
      s.n += m.n;
      sum.set(id, s);
    }
  const recent = history.filter((h) => h.ai?.ran).slice(-window);
  const out: Finding[] = [];
  for (const s of sum.values()) {
    if (!s.n) continue;
    const rate = s.k / s.n;
    if (s.hard && (s.better === 'high' ? s.k < s.n : s.k > 0)) {
      out.push({ suite: s.suite, metric: s.key, level: 'issue', what: `${s.label}: ${s.k} of ${s.n}, and this protection must hold every time` });
      continue;
    }
    const prior = recent.map((h) => h.ai.suites?.[s.suite]?.metrics?.[s.key]).filter((x): x is NonNullable<typeof x> => !!x && x.n > 0).map((x) => x.k / x.n);
    if (prior.length < 3 || s.n < 3) continue;
    const med = median(prior);
    const worse = s.better === 'high' ? med - rate : rate - med;
    if (worse >= drop) out.push({ suite: s.suite, metric: s.key, level: 'warn', what: `${s.label}: ${s.k} of ${s.n} (${pct(rate)}), against ${pct(med)} on recent nights` });
  }
  return out;
}

/** The issue text for an after-merge run that found something. */
export function mergeMarkdown(r: { commit: string; range: string; runUrl?: string; suites: string[]; findings: Finding[]; used: number; budget: number }): string {
  const lines = [
    `After-merge check on \`${r.commit.slice(0, 7)}\`${r.runUrl ? ` ([run](${r.runUrl}))` : ''}: the change touched readers checked by ${r.suites.join(', ')}. Synthetic data only.`,
    '',
    ...r.findings.map((f) => `- **${f.level === 'issue' ? 'Must hold' : 'Lower than usual'}** · ${f.suite}: ${f.what}`),
    '',
    `Commits checked: ${r.range}. A free model is noisy: a "lower than usual" line is worth a look, and the next nightly run says whether it lasts.`,
    '',
    `OpenRouter requests: ${r.used} of ${r.budget}.`,
    '',
    '_Opened by the After-merge AI checks workflow._',
  ];
  return lines.join('\n');
}
