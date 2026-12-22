// ML bench, carrier outlook (#941): the share of each carrier's legs expected on time in the 4 full weeks after this one.
//
//   on time      the carrier scorecard's own rule (sla.ts legOnTime), for legs that finished in the week
//   carriers     those with enough finished legs over enough weeks; the others are listed with what they lack
//   past check   the same outlook made again for every carrier from past dates 4 weeks apart, so no two look at the same
//                weeks. All carriers are judged together: one alone has too few periods to tell the ways apart
//   simple ways  the carrier's last 8 weeks with legs, and all its weeks so far, each weighed by legs
//   used         one way for every carrier: the trained model only when change() calls it better than the closest
//                simple way; otherwise that way
//   range        how far carriers landed from past outlooks, 8 times in 10
// Advice for a person: no booking, allocation or score changes because of it.
import { WEEK, weekStart } from './allocation';
import { change, forecastRows, SHARE_MISS, wilson, type Cell, type Change } from './metrics';
import { quantile, type WayScore } from './mlrate';
import { canonicalRef } from './ref';
import { legOnTime } from './sla';
import type { Mode, ShipmentState } from './types';
import { pastDates, weeksAhead, type SeriesFit, type SeriesJob, type SeriesWay } from './work/mlseries';

export const MIN_LEGS = 40;
export const MIN_CARRIER_WEEKS = 20;
/** a 4-week period with fewer finished legs than this is not scored: one leg would move it by more than 20 points */
export const MIN_PERIOD_LEGS = 5;
const RECENT_W = 8;

export interface CarrierSeries {
  partyId: string;
  mode: Mode;
  start: number;
  thisWeek: number;
  /** share of legs on time a week; null in a week with none */
  y: (number | null)[];
  n: number[];
  legs: number;
  /** the last 8 complete weeks: measured, with its range */
  recent: { k: number; n: number; lo: number; hi: number };
  short: string | null;
}

export function carrierSeries(ships: Iterable<ShipmentState>, now: number): CarrierSeries[] {
  const thisWeek = weekStart(now);
  const by = new Map<string, { mode: Mode; weeks: Map<number, { k: number; n: number }> }>();
  for (const s of ships)
    for (const l of s.legs) {
      const good = legOnTime(l);
      if (l.mode === 'warehouse' || good == null) continue;
      const w = weekStart(l.milestones[l.milestones.length - 1].act!);
      if (w >= thisWeek) continue;
      const id = canonicalRef('party', l.partyId);
      const c = by.get(id) ?? { mode: l.mode, weeks: new Map() };
      const g = c.weeks.get(w) ?? { k: 0, n: 0 };
      g.n++;
      if (good) g.k++;
      c.weeks.set(w, g);
      by.set(id, c);
    }
  return [...by]
    .map(([partyId, { mode, weeks }]): CarrierSeries => {
      const start = Math.min(...weeks.keys()) + WEEK; // the first week is usually cut short, as for the volume forecast
      const cells: { k: number; n: number }[] = [];
      for (let w = start; w < thisWeek; w += WEEK) cells.push(weeks.get(w) ?? { k: 0, n: 0 });
      const legs = cells.reduce((a, c) => a + c.n, 0);
      const r = cells.slice(-RECENT_W).reduce((a, c) => ({ k: a.k + c.k, n: a.n + c.n }), { k: 0, n: 0 });
      const [lo, hi] = wilson(r.k, r.n);
      const short =
        legs < MIN_LEGS || cells.length < MIN_CARRIER_WEEKS
          ? `${legs} finished leg${legs === 1 ? '' : 's'} over ${cells.length} complete week${cells.length === 1 ? '' : 's'}; needs ${MIN_LEGS} over ${MIN_CARRIER_WEEKS}`
          : r.n < MIN_PERIOD_LEGS
            ? `only ${r.n} finished leg${r.n === 1 ? '' : 's'} in the last ${RECENT_W} weeks`
            : null;
      return { partyId, mode, start, thisWeek, y: cells.map((c) => (c.n ? c.k / c.n : null)), n: cells.map((c) => c.n), legs, recent: { ...r, lo, hi }, short };
    })
    .sort((a, b) => Number(!!a.short) - Number(!!b.short) || b.legs - a.legs || (a.partyId < b.partyId ? -1 : 1));
}

export const CARRIER_WAY: Record<SeriesWay, { label: string; plain: string }> = {
  average: { label: 'Last 8 weeks', plain: 'the carrier’s last 8 weeks' },
  usual: { label: 'All weeks so far', plain: 'all the carrier’s weeks so far' },
  last: { label: 'Latest week', plain: 'the latest week' },
  ets: { label: 'Trained model', plain: 'the trained model' },
};
export const carrierJob = (s: CarrierSeries): SeriesJob => ({ y: s.y, n: s.n, simple: ['average', 'usual'], step: 4, max: 1 });

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
/** Periods that can be scored, over every carrier. */
export const periodsOf = (list: CarrierSeries[]) => list.reduce((a, s) => a + pastDates(s.y, 4).filter((t) => weeksAhead(t).reduce((x, w) => x + s.n[w], 0) >= MIN_PERIOD_LEGS).length, 0);

export interface CarrierCheck {
  scores: WayScore[];
  used: WayScore;
  simple: WayScore;
  /** carrier periods scored, and the carriers they came from */
  made: number;
  carriers: number;
  change: Change;
  /** in the order of the carriers given */
  ahead: { mid: number; lo: number; hi: number }[];
}
/** All carriers together, or null when no past period had enough legs. */
export function judgeCarriers(list: CarrierSeries[], fits: SeriesFit[]): CarrierCheck | null {
  const ways = [...new Set(fits.flatMap((f) => f.ways.map((w) => w.way)))].sort((a, b) => Number(a === 'ets') - Number(b === 'ets'));
  // a carrier the model could not follow is left out of the comparison for every way, so all are scored on the same periods
  const all = list.map((s, i) => ({ s, f: fits[i] })).filter(({ f }) => ways.every((w) => f.ways.some((x) => x.way === w)));
  const scored = ways.map((way) => {
    const off = all.flatMap(({ s, f }) =>
      f.ways
        .find((x) => x.way === way)!
        .past.flatMap((p) => {
          const at = weeksAhead(p.at);
          const n = at.reduce((a, w) => a + s.n[w], 0);
          return n < MIN_PERIOD_LEGS ? [] : [{ id: s.partyId, off: at.reduce((a, w) => a + (s.y[w] ?? 0) * s.n[w], 0) / n - mean(p.mid) }];
        }),
    );
    const misses = forecastRows(off.map((x) => Math.abs(x.off)));
    const miss: Cell = SHARE_MISS.calc(misses);
    return { way, miss, misses, off };
  });
  if (!scored.length || !scored[0].off.length) return null;
  const byMiss = [...scored].sort((a, b) => a.miss.value! - b.miss.value!);
  const simple = byMiss.find((x) => x.way !== 'ets')!;
  const model = scored.find((x) => x.way === 'ets');
  const verdict: Change = model ? change(SHARE_MISS, model.misses, simple.misses) : { delta: null, verdict: 'few' };
  const used = model && verdict.verdict === 'better' ? model : simple;
  const offs = used.off.map((x) => x.off);
  const lo = Math.min(0, quantile(offs, 0.1));
  const hi = Math.max(0, quantile(offs, 0.9));
  const only = ({ way, miss }: WayScore): WayScore => ({ way, miss });
  const ahead = fits.map((f) => {
    const mid = mean((f.ways.find((w) => w.way === used.way) ?? f.ways.find((w) => w.way === simple.way)!).ahead);
    return { mid, lo: Math.max(0, mid + lo), hi: Math.min(1, mid + hi) };
  });
  return { scores: byMiss.map(only), used: only(used), simple: only(simple), made: used.off.length, carriers: new Set(used.off.map((x) => x.id)).size, change: verdict, ahead };
}
