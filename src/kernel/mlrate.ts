// ML bench, rate forecast (#941): the price per unit on a lane for the 4 full weeks after this one.
//
//   a price      from the own index (ownindex.ts): tender bids, accepted load tenders or paid invoices. The three are
//                kept apart, and so is each unit, so a forecast is always of one kind of price
//   a week       the middle price of the week, used only when the own index calls it enough: 3 prices from 2 carriers.
//                A week without is a gap: never scored, and never filled in on the screen
//   simple ways  the latest week's price, and the average of the last 8 weeks that have one
//   used         the trained model only when change() calls it better than the closest simple way; otherwise that way
//   range        how far prices landed from past forecasts, 8 times in 10
// Internal only: it is about what carriers charge. It sends no tender and changes no rate card.
import { WEEK, weekStart } from './allocation';
import { change, forecastRows, RATE_MISS, type Cell, type Change } from './metrics';
import { ownIndex, SERIES, type PricePoint, type PriceSeries } from './ownindex';
import type { Mode } from './types';
import { pastDates, weeksAhead, type SeriesFit, type SeriesJob, type SeriesWay, type SimpleWay } from './work/mlseries';

/** fewer weeks with enough prices, or fewer past dates to check on, and nothing is forecast */
export const MIN_PRICED = 14;
export const MIN_DATES = 8;
/** a lane with no usable price for this long has no recent level to carry forward */
export const STALE_W = 6;

export interface RateSeries {
  key: string;
  series: PriceSeries;
  mode: Mode;
  from: string;
  to: string;
  unit: string;
  /** Monday of the first week in y */
  start: number;
  thisWeek: number;
  /** middle price a week in rupees per unit, complete weeks only; null without enough prices */
  y: (number | null)[];
  priced: number;
  prices: number;
  short: string | null;
}
export const rateKey = (series: PriceSeries, mode: Mode, from: string, to: string, unit: string) => `${series}§${mode}|${from}|${to}§${unit}`;

/** Every lane, unit and kind of price, those that can be forecast and hold the most weeks first. */
export function rateSeries(points: PricePoint[], now: number): RateSeries[] {
  const thisWeek = weekStart(now);
  const by = new Map<string, ReturnType<typeof ownIndex>>();
  for (const c of ownIndex(points)) {
    if (c.weekStart >= thisWeek) continue;
    const k = rateKey(c.series, c.mode, c.from, c.to, c.unit);
    const g = by.get(k);
    if (g) g.push(c);
    else by.set(k, [c]);
  }
  return [...by]
    .map(([key, cells]): RateSeries => {
      const { series, mode, from, to, unit } = cells[0];
      const enough = new Map(cells.filter((c) => !c.thin).map((c) => [c.weekStart, c.median]));
      const start = enough.size ? Math.min(...enough.keys()) : thisWeek;
      const y: (number | null)[] = [];
      for (let w = start; w < thisWeek; w += WEEK) y.push(enough.get(w) ?? null);
      const since = [...y].reverse().findIndex((v) => v != null);
      const short =
        enough.size < MIN_PRICED || pastDates(y, 1).length < MIN_DATES
          ? `${enough.size} week${enough.size === 1 ? '' : 's'} with enough prices; a forecast needs at least ${MIN_PRICED}, spread over about 20 weeks. A week needs 3 prices from 2 carriers.`
          : since >= STALE_W
            ? `The last week with enough prices was ${since + 1} weeks ago, too long to carry forward.`
            : null;
      return { key, series, mode, from, to, unit, start, thisWeek, y, priced: enough.size, prices: cells.reduce((a, c) => a + c.n, 0), short };
    })
    .sort((a, b) => Number(!!a.short) - Number(!!b.short) || b.priced - a.priced || SERIES.indexOf(a.series) - SERIES.indexOf(b.series) || (a.key < b.key ? -1 : 1));
}

export const RATE_WAY: Record<SeriesWay, { label: string; plain: string }> = {
  last: { label: 'Latest price', plain: 'the latest week’s price' },
  average: { label: 'Average of 8 weeks', plain: 'the average of the last 8 weeks with a price' },
  usual: { label: 'Average so far', plain: 'the average so far' },
  ets: { label: 'Trained model', plain: 'the trained model' },
};
export const rateJob = (s: RateSeries): SeriesJob => ({ y: s.y, simple: ['last', 'average'] satisfies SimpleWay[], step: 1 });

export interface WayScore {
  way: SeriesWay;
  miss: Cell;
}
export interface RateCheck {
  /** closest first */
  scores: WayScore[];
  used: WayScore;
  /** the simple way the model had to beat */
  simple: WayScore;
  made: number;
  change: Change;
  ahead: { mid: number; lo: number; hi: number }[];
}
/** A value a share p of the way through the sorted list. */
export const quantile = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo);
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

export function judgeRate(s: RateSeries, fit: SeriesFit): RateCheck {
  const scored = fit.ways.map((w) => {
    const pairs = w.past.map((p) => weeksAhead(p.at).flatMap((i, h) => (s.y[i] == null ? [] : [{ mid: p.mid[h], real: s.y[i]! }])));
    const misses = forecastRows(pairs.map((ps) => mean(ps.map((x) => Math.abs(x.real - x.mid) / x.real))));
    return { way: w.way, miss: RATE_MISS.calc(misses), misses, off: pairs.flat().map((x) => x.real / x.mid - 1), ahead: w.ahead };
  });
  const byMiss = [...scored].sort((a, b) => a.miss.value! - b.miss.value!); // stable, and simple ways arrive first
  const simple = byMiss.find((x) => x.way !== 'ets')!;
  const model = scored.find((x) => x.way === 'ets');
  const verdict: Change = model ? change(RATE_MISS, model.misses, simple.misses) : { delta: null, verdict: 'few' };
  const used = model && verdict.verdict === 'better' ? model : simple;
  const lo = Math.min(0, quantile(used.off, 0.1));
  const hi = Math.max(0, quantile(used.off, 0.9));
  const only = ({ way, miss }: WayScore): WayScore => ({ way, miss });
  return { scores: byMiss.map(only), used: only(used), simple: only(simple), made: fit.ways[0].past.length, change: verdict, ahead: used.ahead.map((mid) => ({ mid, lo: mid * (1 + lo), hi: mid * (1 + hi) })) };
}
