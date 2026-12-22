// Training for the ML bench (#936), in the background worker. The model is a random forest from ml-random-forest
// (mljs, MIT); nothing here is a model of our own. Plain numbers in, plain numbers out, and the same seed gives the
// same answer, so a kept recipe can be trained again instead of storing the model.
//
//   split      the oldest rows train, the newest TEST_SHARE test. A training row whose outcome came after the first
//              test row was looked at is dropped: it would not have been known
//   settings   SETTINGS are tried on the training rows alone, by the same split inside them; the best is used
//   drivers    each input in turn is shuffled in the test rows: how much worse the ranking gets is how much the model
//              leans on it. The sign compares the forest's answer with the input at its low and its high quarter
//   scores     open rows are scored by the forest trained again on every row
export interface RiskJob {
  x: number[][]; // oldest first
  y: number[]; // 0 or 1
  at: number[];
  knownAt: number[];
  open: number[][];
  seed: number;
}
export interface Driver {
  input: number; // position in a row
  weight: number; // share of the total, 0 to 1
  sign: 1 | -1 | 0; // 1: a higher value means more risk
}
export interface RiskFit {
  trainedN: number;
  test: { row: number; score: number }[]; // row: position in the job's x
  drivers: Driver[];
  open: number[];
  setting: string;
}
export const TEST_SHARE = 0.3;
const SETTINGS = [
  { name: 'shallow trees', depth: 3, min: 12 },
  { name: 'medium trees', depth: 5, min: 8 },
  { name: 'deep trees', depth: 8, min: 4 },
];
const TREES = 60;

export function rngOf(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Chance that a random late row is ranked above a random on-time one; 0.5 is guessing. */
export function auc(score: number[], y: number[]): number {
  const o = score.map((s, i) => ({ s, y: y[i] })).sort((a, b) => a.s - b.s);
  let rank = 0;
  for (let i = 0; i < o.length; ) {
    let j = i;
    while (j < o.length && o[j].s === o[i].s) j++;
    for (let k = i; k < j; k++) if (o[k].y) rank += (i + j + 1) / 2;
    i = j;
  }
  const n1 = y.filter(Boolean).length;
  const n0 = y.length - n1;
  return n1 && n0 ? (rank - (n1 * (n1 + 1)) / 2) / (n1 * n0) : 0.5;
}
/** The rows to train on and the rows to test on, by time. */
export function splitByTime(at: number[], knownAt: number[], share = TEST_SHARE): { train: number[]; test: number[] } {
  const order = at.map((_, i) => i).sort((a, b) => at[a] - at[b]);
  const cut = Math.floor(order.length * (1 - share));
  const test = order.slice(cut);
  const from = test.length ? at[test[0]] : Infinity;
  return { train: order.slice(0, cut).filter((i) => knownAt[i] <= from), test };
}

export async function fitRisk(job: RiskJob): Promise<RiskFit> {
  const { RandomForestRegression } = await import('ml-random-forest');
  const grow = (idx: number[], s: (typeof SETTINGS)[number]) => {
    const f = new RandomForestRegression({ seed: job.seed, nEstimators: TREES, maxFeatures: 0.6, replacement: false, useSampleBagging: true, noOOB: true, treeOptions: { maxDepth: s.depth, minNumSamples: s.min } });
    f.train(idx.map((i) => job.x[i]), idx.map((i) => job.y[i]));
    return (rows: number[][]): number[] => (rows.length ? f.predict(rows).map((v) => Math.min(1, Math.max(0, v))) : []);
  };
  const { train, test } = splitByTime(job.at, job.knownAt);
  const inner = splitByTime(train.map((i) => job.at[i]), train.map((i) => job.knownAt[i]));
  const it = inner.train.map((i) => train[i]);
  const iv = inner.test.map((i) => train[i]);
  let best = SETTINGS[0];
  let bestAuc = -1;
  for (const s of SETTINGS) {
    const a = auc(grow(it, s)(iv.map((i) => job.x[i])), iv.map((i) => job.y[i]));
    if (a > bestAuc + 0.005) (best = s), (bestAuc = a); // a tie goes to the simpler one
  }
  const f = grow(train, best);
  const tx = test.map((i) => job.x[i]);
  const ty = test.map((i) => job.y[i]);
  const scores = f(tx);
  const base = auc(scores, ty);
  const r = rngOf(job.seed + 1);
  const raw = (job.x[0] ?? []).map((_, c) => {
    let drop = 0;
    const ROUNDS = 5;
    for (let k = 0; k < ROUNDS; k++) {
      const col = tx.map((row) => row[c]);
      for (let i = col.length - 1; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        [col[i], col[j]] = [col[j], col[i]];
      }
      drop += base - auc(f(tx.map((row, i) => row.map((v, q) => (q === c ? col[i] : v)))), ty);
    }
    const s = tx.map((row) => row[c]).sort((a, b) => a - b);
    const lo = s[Math.floor((s.length - 1) * 0.1)];
    const hi = s[Math.floor((s.length - 1) * 0.9)];
    const at = (v: number) => f(tx.map((row) => row.map((w, q) => (q === c ? v : w)))).reduce((a, b) => a + b, 0) / tx.length;
    const d = hi > lo ? at(hi) - at(lo) : 0;
    return { input: c, weight: Math.max(0, drop / ROUNDS), sign: (d > 0.005 ? 1 : d < -0.005 ? -1 : 0) as Driver['sign'] };
  });
  const sum = raw.reduce((a, d) => a + d.weight, 0);
  const all = grow(job.x.map((_, i) => i), best);
  return {
    trainedN: train.length,
    test: test.map((row, i) => ({ row, score: scores[i] })),
    drivers: raw.map((d) => ({ ...d, weight: sum ? d.weight / sum : 0 })).sort((a, b) => b.weight - a.weight),
    open: all(job.open),
    setting: best.name,
  };
}
