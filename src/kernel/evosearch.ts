// Evolution without Claude (#842, house rule 3): a built-in search that breeds versions of the arrival predictor and
// the early-warning rule from a small family people wrote. Every version says: the delay so far, plus a share of each
// of a few plain signals, with its own shares for each mode. The search tunes the shares and nothing else.
//
// It works on the learning share only, and walks forward through it: tune on the past, check on the period after,
// three times over. A mode's shares change only if that helped overall and in most of the periods, because conditions
// drift and a fit to one stretch does not last; how far they may leave the built-in ones is chosen the same way. ONE finalist then goes to the same held-out and final checks as Claude's versions, so the
// thousands of tries here cost no looks at the held-out set. It is seeded by the live version and the data: asked
// twice about the same thing it gives the same answer, so pressing again cannot fish for a lucky pass.
import type { CustomsItem, EtaItem, RuleItem } from './evolve';
import type { Features } from './features';
import { hash, rng } from './ids';

/** the signals, in hours, and the code that works each one out; the search and the written module use the same text */
export const SIGNALS: { id: string; words: string; code: string }[] = [
  { id: 'carried', words: 'the delay so far', code: 'f.carriedDelayH' },
  { id: 'network', words: 'delay others met lately on the steps ahead', code: 'net' },
  { id: 'lane', words: 'the usual delay on this lane, for the part still to go', code: 'Math.max(0, f.laneStats.medianH) * known * (1 - f.fractionDone)' },
  { id: 'laneBad', words: 'a bad day on this lane, for the part still to go', code: 'Math.max(0, f.laneStats.p75H) * known * (1 - f.fractionDone)' },
  { id: 'overdue', words: 'how long the next step is overdue', code: 'f.overdue.length ? Math.max(0, f.overdue[0].lateH) : 0' },
  { id: 'carrier', words: 'delay this carrier added lately, per step ahead', code: 'Math.max(0, f.carrierRecent14d.addedH || 0) * f.route.length' },
];
const BODY = `  var net = 0;
  for (var i = 0; i < f.route.length; i++) if (f.route[i].net7dH != null && f.route[i].netN >= 3) net += Math.max(0, f.route[i].net7dH);
  var known = Math.min(1, f.laneStats.n / 12);
  return [${SIGNALS.map((s) => s.code).join(', ')}];`;

/** The signals of one snapshot. Written by people, so it runs here; tests/logic holds it equal to SIGNALS' code. */
export function signals(f: Features): number[] {
  let net = 0;
  for (const r of f.route) if (r.net7dH != null && r.netN >= 3) net += Math.max(0, r.net7dH);
  const known = Math.min(1, f.laneStats.n / 12);
  const left = 1 - f.fractionDone;
  return [f.carriedDelayH, net, Math.max(0, f.laneStats.medianH) * known * left, Math.max(0, f.laneStats.p75H) * known * left, f.overdue.length ? Math.max(0, f.overdue[0].lateH) : 0, Math.max(0, f.carrierRecent14d.addedH || 0) * f.route.length];
}

type Weights = number[]; // one per signal; for a rule, one more: the share of the late line at which it warns
const START: Weights = SIGNALS.map((_, i) => (i === 0 ? 1 : 0)); // the built-in version: the delay so far
const dot = (w: Weights, x: number[]) => { let s = 0; for (let i = 0; i < x.length; i++) s += w[i] * x[i]; return s; };
/** too few of a mode to tune its shares: it keeps the built-in ones */
export const MODE_MIN = 80;
const ROUNDS = 60;
const BROOD = 10;

const mutate = (w: Weights, r: () => number, size: number): Weights =>
  w.map((v, i) => {
    if (r() > 0.45) return v;
    const step = (r() + r() + r() - 1.5) * size;
    const [lo, hi] = i === 0 ? [0, 1.3] : i === SIGNALS.length ? [0.3, 1.8] : [0, 1.2];
    return Math.min(hi, Math.max(lo, v + step));
  });
/** keep the best of each brood, with smaller steps as it goes; `cost` is lower when better */
async function breed(from: Weights, cost: (w: Weights) => number, r: () => number): Promise<Weights> {
  let best = from,
    bc = cost(from);
  for (let g = 0; g < ROUNDS; g++) {
    if (g % 10 === 0) await new Promise((ok) => setTimeout(ok, 0)); // let the page breathe
    for (let b = 0; b < BROOD; b++) {
      const w = mutate(best, r, 0.5 * (1 - g / ROUNDS) + 0.05);
      const c = cost(w);
      if (c < bc) (best = w), (bc = c);
    }
  }
  return best.map((v) => +v.toFixed(2));
}

const PULLS = [0.02, 0.1]; // how hard the shares are held to the built-in ones, as a share of the starting cost
/** Walks forward through one mode's deliveries, oldest first. Null when tuning would not have held up. */
async function walk<R>(rows: R[], start: Weights, cost: (rs: R[], w: Weights) => number, seed: string, enough: (rs: R[]) => boolean): Promise<{ w: Weights; tried: number } | null> {
  const r = rng(parseInt(hash(seed).slice(-6), 36));
  const tune = (rs: R[], pull: number) => {
    const c0 = cost(rs, start);
    return breed(start, (w) => cost(rs, w) + pull * c0 * w.reduce((a, v, i) => a + Math.abs(v - start[i]), 0), r);
  };
  const at = (share: number) => Math.floor(rows.length * share);
  let best: { pull: number; gain: number } | null = null,
    tried = 0;
  for (const pull of PULLS) {
    let gain = 0,
      wins = 0,
      folds = 0;
    for (const [a, b] of [[0.4, 0.6], [0.6, 0.8], [0.8, 1]]) {
      const past = rows.slice(0, at(a)),
        next = rows.slice(at(a), at(b));
      if (!enough(past) || !enough(next)) continue;
      const w = await tune(past, pull);
      tried += ROUNDS * BROOD;
      const d = cost(next, start) - cost(next, w);
      gain += d;
      folds++;
      if (d > 0) wins++;
    }
    if (folds >= 2 && gain > 0 && wins >= 2 && (!best || gain > best.gain)) best = { pull, gain };
  }
  if (!best) return null;
  const w = await tune(rows, best.pull);
  return w.every((v, i) => Math.abs(v - start[i]) < 0.005) ? null : { w, tried: tried + ROUNDS * BROOD };
}

export interface Finalist {
  title: string;
  rationale: string;
  code: string;
  tried: number;
}
const byMode = <T,>(items: T[], mode: (t: T) => string) => {
  const m = new Map<string, T[]>();
  for (const i of items) m.set(mode(i), [...(m.get(mode(i)) ?? []), i]);
  return [...m].sort(([a], [b]) => (a < b ? -1 : 1));
};
const wordsFor = (found: [string, Weights][]) =>
  found
    .map(([mode, w]) => {
      const top = SIGNALS.map((s, i) => ({ s, i, v: w[i] })).filter((x) => x.i > 0 && x.v >= 0.05).sort((a, b) => b.v - a.v)[0];
      return `${mode}: ${top ? `mostly ${top.s.words}` : 'less weight on the delay so far'}`;
    })
    .join('; ');
const table = (found: [string, Weights][]) => `// Shares found by the built-in search on past deliveries, by mode. In order:\n${SIGNALS.map((s) => `//   ${s.words}`).join('\n')}\nvar SHARES = {\n${found.map(([m, w]) => `  ${JSON.stringify(m)}: [${w.join(', ')}],`).join('\n')}\n};\nvar BUILT_IN = [${START.join(', ')}];\nfunction signals(f) {\n${BODY}\n}\nfunction delay(f, w) {\n  var x = signals(f), d = 0;\n  for (var i = 0; i < x.length; i++) d += w[i] * x[i];\n  return d;\n}`;

/** The best arrival predictor the search finds on the learning share, or null when nothing beats the built-in one there. */
export async function searchEta(train: EtaItem[], liveId: string): Promise<Finalist | null> {
  const found: [string, Weights][] = [];
  let tried = 0;
  for (const [mode, items] of byMode(train.slice(-4000), (i) => i.f.mode)) {
    if (items.length < MODE_MIN) continue;
    const rows = items.map((i) => ({ x: signals(i.f), y: i.target }));
    const err = (rs: typeof rows, w: Weights) => rs.reduce((s, r) => s + Math.abs(dot(w, r.x) - r.y), 0) / rs.length;
    const hit = await walk(rows, START, err, `eta|${liveId}|${mode}|${rows.length}`, (rs) => rs.length >= 15);
    if (hit) found.push([mode, hit.w]), (tried += hit.tried);
  }
  if (!found.length) return null;
  return {
    title: `Tuned signals for ${found.map(([m]) => m).join(', ')}`,
    rationale: `Found by the built-in search, without Claude: ${tried.toLocaleString('en-IN')} mixes of plain signals tried on the learning share. ${wordsFor(found)}.`,
    code: `${table(found)}\n// Predict the delay at delivery, in hours (positive = late).\nfunction predictDelayH(f) {\n  return delay(f, SHARES[f.mode] || BUILT_IN);\n}\n`,
    tried,
  };
}

/** Hours to clear customs (#844): the plan, plus a share of what clearances lately ran over it. Few clearances say little,
 *  so each signal is shrunk by how many it rests on. */
const OVER = ['here', 'usual', 'client'] as const;
const over = (c: CustomsItem['f']['customs']) => [c.plannedH, ...OVER.map((k) => (c[k].addedH * c[k].n) / (c[k].n + 4))];
export async function searchCustoms(train: CustomsItem[], liveId: string): Promise<Finalist | null> {
  const start = [1, 0, 0, 0];
  const found: [string, Weights][] = [];
  let tried = 0;
  for (const [mode, items] of byMode(train.slice(-4000), (i) => i.f.customs.mode)) {
    if (items.length < MODE_MIN) continue;
    const rows = items.map((i) => ({ x: over(i.f.customs), y: i.target }));
    const err = (rs: typeof rows, w: Weights) => rs.reduce((s, r) => s + Math.abs(dot(w, r.x) - r.y), 0) / rs.length;
    const hit = await walk(rows, start, err, `customs|${liveId}|${mode}|${rows.length}`, (rs) => rs.length >= 15);
    if (hit) found.push([mode, hit.w]), (tried += hit.tried);
  }
  if (!found.length) return null;
  const names = found.map(([m]) => m).join(', ');
  return {
    title: `Tuned clearance time for ${names}`,
    rationale: `Found by the built-in search, without Claude: ${tried.toLocaleString('en-IN')} mixes of the plan and what clearances lately ran over it, at the place and for the client, tried on the learning share.`,
    code: `// Shares found by the built-in search on past clearances, by mode. In order: the planned hours, and the hours over plan\n// at this place lately, at this place usually, and for this client.\nvar SHARES = {\n${found.map(([m, w]) => `  ${JSON.stringify(m)}: [${w.join(', ')}],`).join('\n')}\n};\nfunction part(a) {\n  return (a.addedH * a.n) / (a.n + 4); // few clearances say little\n}\n// Predict the hours from arrival to customs clearance.\nfunction predictClearanceH(f) {\n  var c = f.customs, w = SHARES[c.mode];\n  if (!w) return c.plannedH;\n  return Math.max(0, w[0] * c.plannedH + w[1] * part(c.here) + w[2] * part(c.usual) + w[3] * part(c.client));\n}\n`,
    tried,
  };
}

/** The best early-warning rule the search finds on the learning share, or null. It warns when its own estimate of the
 *  delay passes a tuned share of the late line. Tuned on F1, as the frozen test scores it. */
export async function searchRule(train: RuleItem[], liveId: string): Promise<Finalist | null> {
  const start = [...START, 1];
  const rows = train.slice(-1500).map((i) => ({ mode: i.snaps[0].f.mode as string, late: i.late, line: i.snaps[0].f.lateThresholdH, xs: i.snaps.map((s) => signals(s.f)) }));
  const n = SIGNALS.length;
  const miss = (rs: typeof rows, w: Weights) => {
    let tp = 0,
      wrong = 0;
    for (const r of rs) {
      const fired = r.xs.some((x) => dot(w, x) > w[n] * r.line);
      if (fired && r.late) tp++;
      else if (fired !== r.late) wrong++;
    }
    return 1 - (2 * tp) / Math.max(1, 2 * tp + wrong);
  };
  const found: [string, Weights][] = [];
  let tried = 0;
  for (const [mode, items] of byMode(rows, (r) => r.mode)) {
    if (items.length < MODE_MIN) continue;
    // a period can only be learned from, or checked on, if some of its deliveries were late
    const hit = await walk(items, start, miss, `rule|${liveId}|${mode}|${rows.length}`, (rs) => rs.filter((r) => r.late).length >= 5);
    if (hit) found.push([mode, hit.w]), (tried += hit.tried);
  }
  if (!found.length) return null;
  return {
    title: `Tuned warning for ${found.map(([m]) => m).join(', ')}`,
    rationale: `Found by the built-in search, without Claude: ${tried.toLocaleString('en-IN')} mixes of plain signals and warning lines tried on the learning share. ${wordsFor(found)}.`,
    code: `${table(found)}\n// Return null, or a warning that this shipment will deliver late. The last share is of the late line.\nfunction warn(f) {\n  var w = SHARES[f.mode] || BUILT_IN.concat([1]);\n  var d = delay(f, w);\n  if (d <= w[${n}] * f.lateThresholdH) return null;\n  return { severity: d > 3 * f.lateThresholdH ? 'high' : 'medium', title: 'Likely to deliver late', detail: 'Expected about ' + Math.round(d) + ' h late' };\n}\n`,
    tried,
  };
}
