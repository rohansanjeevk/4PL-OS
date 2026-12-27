// Carriers' offers side by side on four measures (#1078): price, on-time record with its range, transit and
// emissions. A person sets a limit on any measure, and an offer that misses one is ruled out of view. Limits are a way
// of looking: they are not stored, change no ranking and no share, and award nothing. Figures come from the module
// that ranks the offers (rfq.ts for a lane tender, orders.ts for a load's leg), never worked out a second way here.
import { fmtKg } from './carbon';
import { wilson } from './metrics';
import type { Ranked, Scorecard } from './orders';
import { PARTY } from './ref';
import type { LaneRanking } from './rfq';

export type CompareKey = 'price' | 'onTime' | 'transit' | 'co2';
export interface OnTimeRecord {
  legs: number;
  onTime: number;
  /** share of legs on time, with its 95% range */
  rate: number;
  lo: number;
  hi: number;
  /** which legs it counts, in words */
  of: string;
}
export interface CompareRow {
  id: string;
  name: string;
  price: number; // rupees a shipment, or for the leg
  /** null: no delivered legs, so no record to judge */
  onTime: OnTimeRecord | null;
  /** days; null when the carrier did not state it */
  transit: number | null;
  /** kg CO2e, an estimate; null without a weight */
  co2: number | null;
}
export type Limits = Partial<Record<CompareKey, number>>;

const inr = (v: number) => (Math.abs(v) >= 1e7 ? `₹${(v / 1e7).toFixed(2)} cr` : Math.abs(v) >= 1e5 ? `₹${(v / 1e5).toFixed(2)} lakh` : `₹${Math.round(v).toLocaleString('en-IN')}`);
export interface MeasureDef {
  key: CompareKey;
  label: string;
  /** which side of a limit is kept */
  keep: 'atMost' | 'atLeast';
  text: (v: number) => string;
  /** why an offer is out, e.g. "price" in "Out on price" */
  word: string;
  missing: string;
  /** an axis figure, when the column's heading carries the unit */
  tick?: (v: number) => string;
}
export const MEASURES: MeasureDef[] = [
  { key: 'price', label: 'Price', keep: 'atMost', text: inr, word: 'price', missing: 'no price' },
  { key: 'onTime', label: 'On time', keep: 'atLeast', text: (v) => `${Math.round(v * 100)}%`, word: 'on-time record', missing: 'no history' },
  { key: 'transit', label: 'Transit, days', keep: 'atMost', text: (v) => `${+v.toFixed(1)} day${+v.toFixed(1) === 1 ? '' : 's'}`, word: 'transit', missing: 'not stated', tick: (v) => String(+v.toFixed(1)) },
  { key: 'co2', label: 'CO2e (estimate)', keep: 'atMost', text: fmtKg, word: 'CO2e', missing: 'no weight' },
];

export const valueOf = (r: CompareRow, k: CompareKey): number | null => (k === 'onTime' ? (r.onTime?.rate ?? null) : r[k]);

/** The bids on a tender's lane, in the ranking's order. */
export const rowsFromLane = (lr: LaneRanking): CompareRow[] =>
  lr.rows.map((x) => ({
    id: x.bid.id,
    name: PARTY[x.bid.partyId]?.name ?? x.bid.partyId,
    price: x.priceInr,
    onTime: x.perf.n ? { legs: x.perf.n, onTime: x.perf.n - x.perf.late, rate: 1 - x.perf.pLate, lo: 1 - x.perf.hi, hi: 1 - x.perf.lo, of: x.perfFrom === 'lane' ? 'legs on this lane' : `${x.bid.laneKey.split('|')[0]} legs` } : null,
    transit: x.bid.transitDays ?? null,
    co2: x.co2Kg,
  }));

/** The carriers a load's leg can be offered to. The record is the plain count of legs; the ranking's own on-time
 *  figure pulls a short record towards an average, which would hide how little is known. */
export const rowsFromLeg = (ranked: Ranked[], cards: Map<string, Scorecard>): CompareRow[] =>
  ranked.map((r) => {
    const c = cards.get(r.partyId);
    const [lo, hi] = c?.legs ? wilson(c.onTime, c.legs) : [0, 1];
    return {
      id: r.partyId,
      name: PARTY[r.partyId]?.name ?? r.partyId,
      price: r.rateInr,
      onTime: c?.legs ? { legs: c.legs, onTime: c.onTime, rate: c.onTime / c.legs, lo, hi, of: 'completed legs' } : null,
      transit: r.transitH / 24,
      co2: r.co2Kg,
    };
  });

export interface Verdict {
  /** the measures whose limit the offer misses */
  out: CompareKey[];
  /** measures with a limit that this offer gives no figure for: it stays in view, and a person has to ask */
  unknown: CompareKey[];
  /** the on-time range crosses the limit, so the record does not settle which side the carrier is on */
  unsure: boolean;
}
export function judge(r: CompareRow, limits: Limits): Verdict {
  const v: Verdict = { out: [], unknown: [], unsure: false };
  for (const m of MEASURES) {
    const lim = limits[m.key];
    if (lim == null) continue;
    const x = valueOf(r, m.key);
    if (x == null) v.unknown.push(m.key);
    else if (m.keep === 'atMost' ? x > lim + 1e-9 : x < lim - 1e-9) v.out.push(m.key);
    if (m.key === 'onTime' && r.onTime && r.onTime.lo < lim && r.onTime.hi > lim) v.unsure = true;
  }
  return v;
}

const NICE = [1, 2, 2.5, 5, 10];
const niceStep = (raw: number) => {
  const p = 10 ** Math.floor(Math.log10(raw));
  return NICE.find((n) => n * p >= raw - 1e-12)! * p;
};
export interface Axis {
  min: number;
  max: number;
  ticks: number[];
  /** how far one press of an arrow key moves the limit */
  step: number;
}
/** An axis that holds every value and range with a little air; null when no offer gives the measure. */
export function axisFor(rows: CompareRow[], key: CompareKey): Axis | null {
  const vals = rows.flatMap((r) => (key === 'onTime' ? (r.onTime ? [r.onTime.lo, r.onTime.hi] : []) : r[key] == null ? [] : [r[key] as number]));
  if (!vals.length) return null;
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const span = hi - lo || Math.abs(hi) * 0.2 || 1;
  const step = niceStep(span / 40);
  const down = (v: number) => +(Math.floor(v / step + 1e-9) * step).toFixed(6);
  const up = (v: number) => +(Math.ceil(v / step - 1e-9) * step).toFixed(6);
  const min = Math.max(0, down(lo - span * 0.08));
  const max = key === 'onTime' ? Math.min(1, up(hi + span * 0.08)) : up(hi + span * 0.08);
  const ts = niceStep((max - min) / 4);
  const ticks: number[] = [];
  for (let t = Math.ceil(min / ts - 1e-9) * ts; t <= max + 1e-9; t += ts) ticks.push(+t.toFixed(6));
  return { min, max, ticks, step };
}
/** A dragged position as a limit: on a step, and no limit at all at the end that lets everyone in. */
export function limitAt(v: number, a: Axis, keep: MeasureDef['keep']): number | undefined {
  const x = Math.min(a.max, Math.max(a.min, +(Math.round(v / a.step) * a.step).toFixed(6)));
  return (keep === 'atMost' ? x >= a.max - 1e-9 : x <= a.min + 1e-9) ? undefined : x;
}
