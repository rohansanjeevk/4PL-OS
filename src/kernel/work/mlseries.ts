// Weekly series with gaps for the ML bench (#941): a rate, or a share of legs on time. The trained model is the volume
// forecast's own (AutoETS, mlets.ts), beside the simple ways the question names. Each is also made again from past
// dates, seeing only the weeks before that date, with the same gap and the same 4 weeks ahead.
import { GAP, H, loadEts, MIN_FIT, MAX_TESTS, AVG, type Ets } from './mlets';

/** last: the newest week that has a value. average: the last 8 weeks that have one. usual: every week so far. */
export type SimpleWay = 'last' | 'average' | 'usual';
export type SeriesWay = SimpleWay | 'ets';
export interface SeriesJob {
  /** oldest first, complete weeks only; null where the week has no value */
  y: (number | null)[];
  /** how many records each week rests on, to weigh the averages; every week counts the same without it */
  n?: number[];
  simple: SimpleWay[];
  /** weeks between past dates: 1 for as many as there are, 4 so that no two look at the same weeks */
  step: number;
  /** the most a value can be, 1 for a share */
  max?: number;
}
export interface SeriesFit {
  /** simple ways first, in the order asked; the model is left out when it could not be made at every date */
  ways: { way: SeriesWay; ahead: number[]; past: { at: number; mid: number[] }[] }[];
}
/** The weeks a forecast made at week `at` is about. */
export const weeksAhead = (at: number): number[] => Array.from({ length: H }, (_, i) => at + GAP + i);
const known = (y: (number | null)[]) => y.filter((v) => v != null).length;

/** Past dates a forecast can be made from and checked, oldest first. */
export function pastDates(y: (number | null)[], step: number): number[] {
  const out: number[] = [];
  for (let t = y.length - GAP - H; t >= MIN_FIT && out.length < MAX_TESTS; t -= step) if (known(y.slice(0, t)) >= MIN_FIT / 2 && weeksAhead(t).some((w) => y[w] != null)) out.push(t);
  return out.reverse();
}

const mean = (xs: { v: number; n: number }[]) => {
  const n = xs.reduce((a, x) => a + x.n, 0);
  return n ? xs.reduce((a, x) => a + x.v * x.n, 0) / n : 0;
};
function make(way: SeriesWay, y: (number | null)[], n: number[] | undefined, E: Ets): number[] | null {
  const has = y.flatMap((v, i) => (v == null ? [] : [{ v, n: n ? n[i] : 1 }]));
  if (!has.length) return null;
  const flat = (v: number) => Array<number>(H).fill(v);
  if (way === 'last') return flat(has[has.length - 1].v);
  if (way === 'average') return flat(mean(has.slice(-AVG)));
  if (way === 'usual') return flat(mean(has));
  // the model needs a value in every week: one without keeps the last known, and is never scored
  let hold = has[0].v;
  const m = new E(1, 'AZN');
  try {
    m.fit(y.map((v) => (hold = v ?? hold)));
    const p = m.predict(GAP + H, 0.8).point;
    return p.every(Number.isFinite) ? p.slice(GAP) : null;
  } catch {
    return null; // no form fits this series
  } finally {
    m.free();
  }
}

export async function fitSeries(jobs: SeriesJob[]): Promise<SeriesFit[]> {
  const E = await loadEts();
  return jobs.map(({ y, n, simple, step, max = Infinity }) => {
    const dates = pastDates(y, step);
    const ways: SeriesFit['ways'] = [];
    for (const way of [...simple, 'ets'] as SeriesWay[]) {
      const at = (t: number) => make(way, y.slice(0, t), n?.slice(0, t), E)?.map((v) => Math.min(max, Math.max(0, v)));
      const ahead = at(y.length);
      const past = dates.flatMap((t) => {
        const mid = ahead && at(t);
        return mid ? [{ at: t, mid }] : [];
      });
      if (ahead && past.length === dates.length) ways.push({ way, ahead, past });
    }
    return { ways };
  });
}
