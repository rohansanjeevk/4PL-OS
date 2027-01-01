// Labour planning (#176): people needed per shift and step at a site for the next two weeks, against the people
// planned.
//
//   volume     the site's day as in the warehouse twin (lines and inbound pallets from its stock records, or
//              typical volumes), scaled each week by the volume forecast (#122) for the lanes that end at the
//              site: the forecast over the recent weekly average, with its 10% to 90% range. With no forecast
//              for those lanes the day is used as it is and the screen says there is no range
//   work       minutes per unit at each step from the site's pace and layout, as the twin uses them: put away
//              adds the drive to an average location and back, picking adds walking per line
//   weekdays   each weekday's share of arrivals at the site over the recent weeks; even with under 50
//   shifts     the day's work split over the site's shifts by their hours
//   needed     work in a shift divided by the shift's minutes at 85% of the time on task, rounded up, per step,
//              for the low, middle and high volume
//   planned    the roster from the twin, or the people planned for that day and shift where a person has
//              entered them
//   gap        planned less needed at the middle volume; short when planned is below the middle, sure to be
//              short when below the low end. Closing a gap with overtime or agency staff is priced at hourly
//              rates entered for the site (typical rates until then, said on screen); cost is internal
import type { KernelEvent, ShipmentState } from './types';
import { STEPS, distances, pickDistance, type Day, type Step, type WhSetup } from './whtwin';
import { forecastLane, weekStart, weeklyVolumes, WEEK, HISTORY_WEEKS } from './allocation';
import type { FamilyId } from './eventfamily';

const D = 864e5;
export const ON_TASK = 0.85;
export const HORIZON_DAYS = 14;
export const TYPICAL_RATES = { overtime: 260, agency: 340 }; // INR per person-hour, assumptions until entered

export type LabourEvent =
  | { type: 'LABOUR_PLANNED'; site: string; day: string; shift: string; people: Record<Step, number> }
  | { type: 'LABOUR_RATES_SET'; site: string; overtime: number; agency: number };

/** Security-pack family of each LabourEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const LABOUR_EVENT_FAMILY: Record<LabourEvent['type'], FamilyId> = {
  LABOUR_PLANNED: 'warehouse',
  LABOUR_RATES_SET: 'warehouse',
};

export interface LabourState {
  planned: Map<string, Record<Step, number>>; // `${site}|${day}|${shift}`
  rates: Map<string, { overtime: number; agency: number }>;
}
type Ev<T extends LabourEvent['type']> = Extract<KernelEvent, { type: T }>;
const okN = (v: unknown, hi: number) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= hi;
export const planKey = (site: string, day: string, shift: string) => `${site}|${day}|${shift}`;
export function projectLabour(events: KernelEvent[]): LabourState {
  const st: LabourState = { planned: new Map(), rates: new Map() };
  for (const e of events) {
    if (e.type === 'LABOUR_PLANNED') {
      const x = e as Ev<'LABOUR_PLANNED'>;
      if (!x.site || !/^\d{4}-\d{2}-\d{2}$/.test(x.day ?? '') || !x.shift || !STEPS.every((k) => okN(x.people?.[k], 500))) continue;
      st.planned.set(planKey(x.site, x.day, x.shift), { ...x.people });
    } else if (e.type === 'LABOUR_RATES_SET') {
      const x = e as Ev<'LABOUR_RATES_SET'>;
      if (x.site && okN(x.overtime, 1e5) && okN(x.agency, 1e5) && x.overtime > 0 && x.agency > 0) st.rates.set(x.site, { overtime: x.overtime, agency: x.agency });
    }
  }
  return st;
}

/** Minutes of work per unit at each step, as the twin counts it. */
export function minutesPerUnit(s: WhSetup, fastShare = 0.8): Record<Step, number> {
  const p = s.pace;
  const d = distances(s.layout);
  const meanD = d.reduce((a, b) => a + b, 0) / Math.max(1, d.length);
  return { receive: p.receive, putaway: p.putaway + (2 * meanD) / p.driveMpm, pick: p.pick + (2 * pickDistance(s.layout, false, fastShare)) / p.walkMpm / p.linesPerTrip, pack: p.pack, load: p.load };
}
/** Units of work at each step in a day. */
export function unitsOf(day: Day): Record<Step, number> {
  const lines = day.orders.reduce((a, o) => a + o.lines, 0);
  const outPallets = day.orders.reduce((a, o) => a + o.pallets, 0);
  const inPallets = day.trucks.reduce((a, t) => a + t.pallets, 0);
  return { receive: inPallets, putaway: inPallets, pick: lines, pack: day.orders.length, load: outPallets };
}

export interface Index {
  mid: number;
  lo: number;
  hi: number;
  lanes: number; // lanes that end at the site with a forecast
  /** each weekday's volume against the average day (Sunday first), from arrivals at the site; all 1 without enough history */
  weekday: number[];
}
export const FLAT_WEEK = [1, 1, 1, 1, 1, 1, 1];
/** Each weekday's share of arrivals at the site over the recent weeks, as a multiple of the average day. Flat with under 50 arrivals. */
export function weekdayProfile(site: string, ships: Iterable<ShipmentState>, now: number): number[] {
  const n = [0, 0, 0, 0, 0, 0, 0];
  let total = 0;
  for (const s of ships)
    for (const l of s.legs) {
      if (l.to !== site || l.mode === 'warehouse') continue;
      const last = l.milestones[l.milestones.length - 1];
      const t = last?.act ?? last?.plannedAt;
      if (t == null || t > now || t < now - HISTORY_WEEKS * WEEK) continue;
      n[new Date(t).getUTCDay()]++;
      total++;
    }
  if (total < 50) return [...FLAT_WEEK];
  return n.map((x) => (x / total) * 7);
}
/** Volume next week against the recent weekly average, over lanes that end at the site. Null with no forecast. */
export function forecastIndex(site: string, ships: Iterable<ShipmentState>, now: number): Index | null {
  const all = [...ships];
  const vols = weeklyVolumes(all);
  const thisWeek = weekStart(now);
  let mid = 0,
    lo = 0,
    hi = 0,
    base = 0,
    lanes = 0;
  for (const [key, byWeek] of vols) {
    if (key.split('|')[2] !== site) continue;
    const f = forecastLane(byWeek, thisWeek);
    if (!f) continue;
    let sum = 0,
      n = 0;
    for (let w = thisWeek - WEEK; w >= thisWeek - HISTORY_WEEKS * WEEK; w -= WEEK, n++) sum += [...(byWeek.get(w)?.values() ?? [])].reduce((a, b) => a + b, 0);
    mid += f.mean;
    lo += f.lo;
    hi += f.hi;
    base += sum / Math.max(1, n);
    lanes++;
  }
  if (!lanes || base <= 0) return null;
  return { mid: mid / base, lo: lo / base, hi: hi / base, lanes, weekday: weekdayProfile(site, all, now) };
}

export interface ShiftNeed {
  day: string;
  shift: string;
  needed: { lo: Record<Step, number>; mid: Record<Step, number>; hi: Record<Step, number> };
  planned: Record<Step, number>;
  plannedBy: 'roster' | 'entered';
  /** planned less needed at the middle volume, per step and in total */
  gap: Record<Step, number>;
  total: { needed: number; lo: number; hi: number; planned: number; gap: number };
  state: 'short' | 'sure short' | 'covered';
  /** cost to close the gap for the shift's hours (internal) */
  closeInr: { overtime: number; agency: number };
}
/** The queues the Labour plan shift list can be filtered to (#1896): short is every shift short
 *  at the middle volume, in the same meaning the summary line counts (so it includes the sure
 *  ones); sure short is short even at the low end, as the summary counts; covered is the rest.
 *  Filtering changes only what is shown; it never plans people or sets rates. */
export type LabourQueue = 'short' | 'sure short' | 'covered' | 'all';
export function filterShifts<T extends { state: ShiftNeed['state'] }>(rows: readonly T[], queue: LabourQueue): T[] {
  if (queue === 'all') return [...rows];
  if (queue === 'covered') return rows.filter((x) => x.state === 'covered');
  if (queue === 'sure short') return rows.filter((x) => x.state === 'sure short');
  return rows.filter((x) => x.state !== 'covered');
}
const ymd = (t: number) => new Date(t).toISOString().slice(0, 10);
const sum = (r: Record<Step, number>) => STEPS.reduce((a, k) => a + r[k], 0);
/** People needed against planned for each shift of the next 14 days. */
export function plan(s: WhSetup, day: Day, index: Index | null, st: LabourState, now: number, fastShare = day.fastShare): ShiftNeed[] {
  const mpu = minutesPerUnit(s, fastShare);
  const units = unitsOf(day);
  const hours = s.shifts.reduce((a, x) => a + (x.to - x.from), 0);
  const rates = st.rates.get(s.site) ?? TYPICAL_RATES;
  const need = (f: number, x: WhSetup['shifts'][number]) => Object.fromEntries(STEPS.map((k) => [k, Math.ceil((units[k] * f * mpu[k] * ((x.to - x.from) / hours)) / ((x.to - x.from) * 60 * ON_TASK) - 1e-9)])) as Record<Step, number>;
  const out: ShiftNeed[] = [];
  const ix = index ?? { mid: 1, lo: 1, hi: 1, lanes: 0, weekday: FLAT_WEEK };
  for (let i = 0; i < HORIZON_DAYS; i++) {
    const d = ymd(now + i * D);
    const wd = ix.weekday[new Date(now + i * D).getUTCDay()] ?? 1;
    for (const x of s.shifts) {
      const entered = st.planned.get(planKey(s.site, d, x.label));
      const planned = entered ?? { ...x.people };
      const mid = need(ix.mid * wd, x);
      const gap = Object.fromEntries(STEPS.map((k) => [k, planned[k] - mid[k]])) as Record<Step, number>;
      const lo = need(ix.lo * wd, x);
      const short = STEPS.filter((k) => gap[k] < 0);
      const hrs = x.to - x.from;
      const missing = short.reduce((a, k) => a - gap[k], 0);
      out.push({
        day: d,
        shift: x.label,
        needed: { lo, mid, hi: need(ix.hi * wd, x) },
        planned,
        plannedBy: entered ? 'entered' : 'roster',
        gap,
        total: { needed: sum(mid), lo: sum(lo), hi: sum(need(ix.hi * wd, x)), planned: sum(planned), gap: sum(planned) - sum(mid) },
        state: STEPS.some((k) => planned[k] < lo[k]) ? 'sure short' : short.length ? 'short' : 'covered',
        closeInr: { overtime: missing * hrs * rates.overtime, agency: missing * hrs * rates.agency },
      });
    }
  }
  return out;
}
