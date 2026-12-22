// the library ships no types, and the server's type check reaches this file without the app's declarations
/// <reference path="../../ml-isolation-forest.d.ts" />
// Unusual rows for the ML bench (#939): an isolation forest (the open-source ml-isolation-forest) scores how easily each
// row is set apart from the rest. It is given no answers, so what the audit found stays out of it.
// Runs in a background worker; the library loads only when a person asks for it.
import { rngOf } from './mlforest';

export interface UnusualFit {
  /** 0 to 1 per row; higher is more unusual */
  score: number[];
  /** per row and input: how much less unusual the row would be if that input were like its peers' */
  part: number[][];
}
const TREES = 100;

/** `x`: one row per invoice, every input measured from its peers, so 0 is ordinary. */
export async function fitUnusual(x: number[][], seed: number): Promise<UnusualFit> {
  const { IsolationForest } = await import('ml-isolation-forest');
  const f = new IsolationForest({ nEstimators: TREES });
  // the library draws from Math.random only while training, which is synchronous: swapped for a seeded one and put
  // back, so the same invoices always give the same answer and nothing else ever sees it
  const was = Math.random;
  Math.random = rngOf(seed);
  try {
    f.train(x);
  } finally {
    Math.random = was;
  }
  const score = f.predict(x);
  const cols = x[0]?.length ?? 0;
  const part = x.map(() => new Array<number>(cols).fill(0));
  for (let c = 0; c < cols; c++) {
    const without = f.predict(x.map((r) => (r[c] === 0 ? r : r.map((v, i) => (i === c ? 0 : v)))));
    x.forEach((r, i) => (part[i][c] = r[c] === 0 ? 0 : score[i] - without[i]));
  }
  return { score, part };
}
