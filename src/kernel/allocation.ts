// Volume forecast and carrier allocations (#122): how much each lane will ship week by week, the space held
// with carriers, and the minimum volumes promised to them.
//
//   weekly volume    legs departing on a lane in each week (Monday to Sunday, UTC), from the leg's first step:
//                    its actual time, else its latest estimate, else its plan
//   forecast         for a coming week: the mean of the last 8 complete weeks, with the 10th to 90th percentile
//                    of those weeks as its range. An estimate. Legs already booked for the week are measured and
//                    shown beside it, never added to it
//   backtest         the same forecast made for each past week from the 8 weeks before it, set against what came:
//                    the share of weeks inside the range, and the mean miss
//   allocation       space a carrier holds for us on a lane, shipments a week, between two dates, optionally with
//                    a minimum we committed to and a penalty per shipment short
//   used             legs on the lane with that carrier departing in the week
//   shortfall        for a finished week: (minimum − used) × the penalty, measured. For a coming week: what is
//                    still needed from the volume not yet booked, and whether the forecast can cover it
//   suggested split  the coming week's unbooked volume shared out: minimums first, dearest penalty first, then
//                    the rest wherever space is held. A person agrees it; nothing is booked by the page.
import type { KernelEvent, Mode, ShipmentState } from './types';
import type { FamilyId } from './eventfamily';

const D = 864e5;
export const WEEK = 7 * D;
export const HISTORY_WEEKS = 8;
/** Monday 00:00 UTC of the week holding t. */
export const weekStart = (t: number) => {
  const d = new Date(t);
  const day = (d.getUTCDay() + 6) % 7;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day);
};
export const laneKeyOf = (mode: Mode, from: string, to: string) => `${mode}|${from}|${to}`;

export interface Allocation {
  id: string;
  partyId: string;
  laneKey: string;
  perWeek: number; // space held
  from: number;
  to: number;
  minPerWeek?: number; // committed minimum
  penaltyInr?: number; // per shipment short of the minimum
  note?: string;
}
export type AllocationEvent =
  | { type: 'ALLOCATION_SET'; allocation: Allocation }
  | { type: 'ALLOCATION_REMOVED'; allocationId: string }
  | { type: 'ALLOCATION_SPLIT_AGREED'; laneKey: string; week: number; split: { partyId: string; shipments: number }[] };

/** Security-pack family of each AllocationEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const ALLOCATION_EVENT_FAMILY: Record<AllocationEvent['type'], FamilyId> = {
  ALLOCATION_SET: 'orders',
  ALLOCATION_REMOVED: 'orders',
  ALLOCATION_SPLIT_AGREED: 'orders',
};

type Ev<T extends AllocationEvent['type']> = Extract<KernelEvent, { type: T }>;
export interface AllocationState extends Allocation {
  by: string;
  at: number;
}
export interface AgreedSplit {
  laneKey: string;
  week: number;
  split: { partyId: string; shipments: number }[];
  by: string;
  at: number;
}
export function projectAllocations(events: KernelEvent[]): { allocations: AllocationState[]; agreed: Map<string, AgreedSplit> } {
  const m = new Map<string, AllocationState>();
  const agreed = new Map<string, AgreedSplit>();
  for (const e of events) {
    if (e.type === 'ALLOCATION_SET') {
      const a = (e as Ev<'ALLOCATION_SET'>).allocation;
      if (!(a.perWeek > 0) || a.to <= a.from || (a.minPerWeek ?? 0) > a.perWeek) continue; // a minimum above the space held makes no sense
      m.set(a.id, { ...a, by: e.actor, at: e.recordedAt });
    } else if (e.type === 'ALLOCATION_REMOVED') m.delete((e as Ev<'ALLOCATION_REMOVED'>).allocationId);
    else if (e.type === 'ALLOCATION_SPLIT_AGREED') {
      const x = e as Ev<'ALLOCATION_SPLIT_AGREED'>;
      agreed.set(`${x.laneKey}|${x.week}`, { laneKey: x.laneKey, week: x.week, split: x.split, by: e.actor, at: e.recordedAt });
    }
  }
  return { allocations: [...m.values()], agreed };
}

/** Legs by lane, week and carrier. */
export type Volumes = Map<string, Map<number, Map<string, number>>>;
export function weeklyVolumes(ships: Iterable<ShipmentState>): Volumes {
  const out: Volumes = new Map();
  for (const s of ships)
    for (const l of s.legs) {
      if (l.mode === 'warehouse') continue;
      const first = l.milestones[0];
      if (!first) continue;
      const w = weekStart(first.act ?? first.est ?? first.plannedAt);
      const k = laneKeyOf(l.mode, l.from, l.to);
      let byWeek = out.get(k);
      if (!byWeek) out.set(k, (byWeek = new Map()));
      let byParty = byWeek.get(w);
      if (!byParty) byWeek.set(w, (byParty = new Map()));
      byParty.set(l.partyId, (byParty.get(l.partyId) ?? 0) + 1);
    }
  return out;
}
const total = (m?: Map<string, number>) => (m ? [...m.values()].reduce((a, b) => a + b, 0) : 0);
const q = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo);
};

export interface Forecast {
  mean: number;
  lo: number;
  hi: number;
  weeks: number; // complete weeks it rests on
}
/** The forecast for any week after `asOfWeek`, from the HISTORY_WEEKS complete weeks before `asOfWeek`. Null with fewer than 4. */
export function forecastLane(byWeek: Map<number, Map<string, number>> | undefined, asOfWeek: number): Forecast | null {
  if (!byWeek) return null;
  const first = Math.min(...byWeek.keys());
  const xs: number[] = [];
  for (let w = asOfWeek - WEEK; w >= asOfWeek - HISTORY_WEEKS * WEEK && w >= first; w -= WEEK) xs.push(total(byWeek.get(w)));
  if (xs.length < 4) return null;
  return { mean: xs.reduce((a, b) => a + b, 0) / xs.length, lo: q(xs, 0.1), hi: q(xs, 0.9), weeks: xs.length };
}
export interface Backtest {
  weeks: number;
  inside: number; // weeks whose volume fell inside the forecast range
  meanMiss: number; // mean absolute difference, shipments
}
/** How the forecast would have done over the weeks before `thisWeek`. */
export function backtest(byWeek: Map<number, Map<string, number>> | undefined, thisWeek: number, span = 12): Backtest {
  let weeks = 0,
    inside = 0,
    miss = 0;
  for (let w = thisWeek - WEEK; w >= thisWeek - span * WEEK; w -= WEEK) {
    const f = forecastLane(byWeek, w);
    if (!f) continue;
    const actual = total(byWeek!.get(w));
    weeks++;
    if (actual >= f.lo && actual <= f.hi) inside++;
    miss += Math.abs(actual - f.mean);
  }
  return { weeks, inside, meanMiss: weeks ? miss / weeks : NaN };
}

export interface CarrierWeek {
  allocationId: string;
  partyId: string;
  held: number;
  min: number;
  penaltyInr: number;
  used: number; // measured: legs departing or booked in the week
  /** finished week: shipments short of the minimum and the penalty, measured */
  short: number;
  shortInr: number;
  /** coming week: more needed from unbooked volume to reach the minimum */
  needs: number;
  suggested: number; // of the unbooked forecast
}
export interface LaneWeek {
  laneKey: string;
  week: number;
  past: boolean;
  booked: number; // measured, every carrier
  forecast: Forecast | null; // coming weeks only
  held: number; // space held by all allocations
  carriers: CarrierWeek[];
  unbooked: number; // forecast mean − booked, not below 0 (estimate)
  spaceShort: number; // forecast mean above the space held (estimate)
  minAtRisk: number; // minimums the unbooked volume cannot cover, shipments
  minAtRiskInr: number; // and their penalty (estimate)
  unallocated: number; // suggested volume with no space held for it
}

/** One lane in one week: what is booked, held, forecast and committed, and a suggested split of what is not yet booked. */
export function laneWeek(laneKey: string, week: number, vols: Volumes, allocations: Allocation[], thisWeek: number): LaneWeek {
  const byWeek = vols.get(laneKey);
  const byParty = byWeek?.get(week);
  const past = week < thisWeek;
  const forecast = past ? null : forecastLane(byWeek, thisWeek);
  const booked = total(byParty);
  const live = allocations.filter((a) => a.laneKey === laneKey && a.from <= week && a.to > week);
  const carriers: CarrierWeek[] = live.map((a) => {
    const used = byParty?.get(a.partyId) ?? 0;
    const min = a.minPerWeek ?? 0;
    const short = past ? Math.max(0, min - used) : 0;
    return { allocationId: a.id, partyId: a.partyId, held: a.perWeek, min, penaltyInr: a.penaltyInr ?? 0, used, short, shortInr: short * (a.penaltyInr ?? 0), needs: past ? 0 : Math.max(0, min - used), suggested: 0 };
  });
  const held = carriers.reduce((a, c) => a + c.held, 0);
  const unbooked = forecast ? Math.max(0, Math.round(forecast.mean) - booked) : 0;
  // share out the unbooked volume: minimums first, dearest penalty first; then wherever space is still held
  let left = unbooked;
  for (const c of [...carriers].sort((a, b) => b.penaltyInr - a.penaltyInr)) {
    const give = Math.min(left, c.needs, Math.max(0, c.held - c.used));
    c.suggested += give;
    left -= give;
  }
  for (const c of carriers) {
    const give = Math.min(left, Math.max(0, c.held - c.used - c.suggested));
    c.suggested += give;
    left -= give;
  }
  const stillShort = carriers.map((c) => ({ c, n: Math.max(0, c.needs - c.suggested) }));
  return {
    laneKey,
    week,
    past,
    booked,
    forecast,
    held,
    carriers,
    unbooked,
    spaceShort: forecast && live.length ? Math.max(0, Math.round(forecast.mean) - held) : 0,
    minAtRisk: stillShort.reduce((a, x) => a + x.n, 0),
    minAtRiskInr: stillShort.reduce((a, x) => a + x.n * x.c.penaltyInr, 0),
    unallocated: left,
  };
}

/** The queues the Forecast and space lane list can be filtered to (#1914). Space held is
 *  any allocation on the lane, the same fact the lane option already states; with a
 *  minimum is the narrower queue where a shortfall can incur a penalty; no space held
 *  is lanes with recent volume and no allocation yet. Filtering changes only which
 *  lanes are shown; it never changes a forecast, allocation, minimum or penalty. */
export type AllocationLaneQueue = 'minimum' | 'held' | 'none' | 'all';
export function filterAllocationLanes<T extends { key: string }>(
  lanes: readonly T[],
  allocations: readonly Pick<Allocation, 'laneKey' | 'minPerWeek'>[],
  queue: AllocationLaneQueue,
): T[] {
  if (queue === 'all') return [...lanes];
  return lanes.filter((l) => {
    const mine = allocations.filter((a) => a.laneKey === l.key);
    if (queue === 'held') return mine.length > 0;
    if (queue === 'minimum') return mine.some((a) => (a.minPerWeek ?? 0) > 0);
    return mine.length === 0;
  });
}

/** The queues the Forecast and space weeks table can be filtered to (#2092). Needs
 *  attention is a week whose row already warns: the forecast above the space held, a
 *  minimum at risk or already short, suggested volume with no space held for it, or a
 *  carrier over the space held. Past and this-week-and-coming partition the weeks.
 *  Filtering changes only which week rows are shown; it never changes a forecast,
 *  allocation, minimum, penalty or suggested split. */
export type LaneWeekQueue = 'attention' | 'space' | 'minimum' | 'past' | 'coming' | 'all';
export function filterLaneWeeks<
  T extends Pick<LaneWeek, 'past' | 'spaceShort' | 'minAtRisk' | 'unallocated'> & { carriers: readonly Pick<CarrierWeek, 'held' | 'used' | 'short'>[] },
>(weeks: readonly T[], queue: LaneWeekQueue): T[] {
  if (queue === 'all') return [...weeks];
  return weeks.filter((w) => {
    if (queue === 'past') return w.past;
    if (queue === 'coming') return !w.past;
    if (queue === 'space') return w.spaceShort > 0;
    if (queue === 'minimum') return w.minAtRisk > 0 || w.carriers.some((c) => c.short > 0);
    return w.spaceShort > 0 || w.minAtRisk > 0 || w.unallocated > 0 || w.carriers.some((c) => c.short > 0 || c.used > c.held);
  });
}

/** Penalties already incurred: finished weeks short of a minimum, over the weeks given. Measured. */
export function penaltiesIncurred(vols: Volumes, allocations: Allocation[], fromWeek: number, thisWeek: number): { shipments: number; inr: number } {
  let shipments = 0,
    inr = 0;
  for (const a of allocations) {
    if (!a.minPerWeek) continue;
    for (let w = Math.max(fromWeek, weekStart(a.from)); w < thisWeek && w < a.to; w += WEEK) {
      if (w < a.from) continue;
      const used = vols.get(a.laneKey)?.get(w)?.get(a.partyId) ?? 0;
      const s = Math.max(0, a.minPerWeek - used);
      shipments += s;
      inr += s * (a.penaltyInr ?? 0);
    }
  }
  return { shipments, inr };
}

/** Practice allocations for the busiest lanes: space a little above recent volume, a minimum a little below. Sandbox only. */
export function sampleAllocations(vols: Volumes, thisWeek: number, lanes = 3): Allocation[] {
  const recent = (k: string) => {
    let n = 0;
    for (let w = thisWeek - 8 * WEEK; w < thisWeek; w += WEEK) n += total(vols.get(k)?.get(w));
    return n;
  };
  const out: Allocation[] = [];
  for (const k of [...vols.keys()].sort((a, b) => recent(b) - recent(a)).slice(0, lanes)) {
    const byParty = new Map<string, number>();
    for (let w = thisWeek - 8 * WEEK; w < thisWeek; w += WEEK) for (const [p, n] of vols.get(k)?.get(w) ?? []) byParty.set(p, (byParty.get(p) ?? 0) + n);
    for (const [p, n] of byParty) {
      const avg = n / 8;
      const perWeek = Math.max(1, Math.ceil(avg * 1.2));
      out.push({ id: `al:${p}:${k}`, partyId: p, laneKey: k, perWeek, from: thisWeek - 4 * WEEK, to: thisWeek + 12 * WEEK, minPerWeek: Math.min(perWeek, Math.max(1, Math.round(avg * 0.9))), penaltyInr: k.startsWith('ocean') ? 20000 : k.startsWith('air') ? 12000 : 5000, note: 'Practice allocation (simulated)' });
    }
  }
  return out;
}
