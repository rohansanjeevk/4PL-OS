// Yard and gate twin (#177): a day of trucks at one site's gate, yard and doors, simulated minute by minute
// before it happens, so waiting and detention show up ahead of a peak day and changes can be tried.
//
//   doors        the site's dock setup (#129, `kernel/docks.ts`): how many doors, the slot length, the receiving
//                hours and the free time before detention. Not redefined here
//   yard         what the dock setup lacks: yard spots where a truck waits for a door, gate lanes and minutes to
//                check a truck in, yard movers and minutes per move from a spot to a door. Entered per site
//                (`YARD_SETUP_SET`); typical figures until then, and the screen says so
//   a peak day   appointments spread evenly over the slot grid, as many as the busiest recent day at the site
//                plus a quarter, or 9 in 10 slots where the site has no appointments recorded. A truck beyond
//                the slots is not booked and is counted, not simulated. Simulated
//   arrivals     each truck arrives at its slot plus an offset drawn from the site's recorded gate times (arrival
//                less slot start) where there are at least 30, typical offsets otherwise, labelled
//   handling     minutes on the door, drawn from recorded gate times (release less start on the dock) where there
//                are at least 30, typical otherwise, labelled
//   flow         a truck checks in at a gate lane only when a door is free or a yard spot is, so a full yard
//                backs trucks up at the gate. A free door within receiving hours takes the truck from the gate
//                directly, else the first truck waiting in the yard, moved by a yard mover. Doors finish every
//                truck on site after closing, and that work is counted
//   results      30 runs with different draws; each figure is the middle run with the 10% to 90% range across
//                runs: trucks queued at the gate at the worst minute, waiting per truck (gate arrival to start on
//                the door, as the dock screen measures it), detention hours, door use in receiving hours
//   what-ifs     another door, longer receiving hours, a different slot length, tighter arrival windows (the
//                offsets halved)
import type { KernelEvent } from './types';
import { type DockSetup, type DockState, slotsOf, dayStart } from './docks';
import { band, type Band } from './whtwin';
import { wilson } from './metrics';
import type { FamilyId } from './eventfamily';

const MIN = 6e4;
const D = 864e5;
export const RUNS = 30;
export const MIN_RECORDS = 30;
/** Peak day: the busiest recent day plus this share, when the site has appointments recorded. */
export const PEAK_UPLIFT = 1.25;
/** Peak day when nothing is recorded: this share of the day's slots booked. */
export const PEAK_FILL = 0.9;
/** Arrival offsets from the slot start in minutes, typical until a site has its own: most near the slot, a quarter late. */
export const TYPICAL_ARRIVE = [-25, -20, -15, -10, -10, -5, -5, 0, 0, 0, 5, 5, 10, 10, 15, 20, 40, 60, 90, 120];
/** Minutes on the door, typical until a site has its own. */
export const TYPICAL_HANDLE = [40, 45, 50, 55, 55, 60, 60, 60, 65, 70, 75, 90];

export interface YardSetup {
  site: string;
  spots: number; // trucks the yard holds waiting for a door
  gates: number; // gate lanes checking trucks in at once
  gateMin: number; // minutes to check a truck in
  movers: number; // yard tractors moving trucks from a spot to a door
  moveMin: number; // minutes per move
}
export type YardEvent = { type: 'YARD_SETUP_SET'; setup: YardSetup };

/** Security-pack family of each YardEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const YARD_EVENT_FAMILY: Record<YardEvent['type'], FamilyId> = {
  YARD_SETUP_SET: 'warehouse',
};

export const typicalYard = (site: string, doors: number): YardSetup => ({
  site,
  spots: 2 * doors,
  gates: 1,
  gateMin: 5,
  movers: 1,
  moveMin: 6,
});
const num = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
export const okYard = (s: YardSetup) => !!s?.site && num(s.spots, 0, 500) && num(s.gates, 1, 20) && num(s.gateMin, 0, 120) && num(s.movers, 0, 50) && num(s.moveMin, 0, 120) && (s.movers > 0 || s.moveMin === 0);
export function projectYard(events: KernelEvent[]): Map<string, YardSetup & { by: string; at: number }> {
  const out = new Map<string, YardSetup & { by: string; at: number }>();
  for (const e of events) {
    if (e.type !== 'YARD_SETUP_SET') continue;
    const s = (e as Extract<KernelEvent, { type: 'YARD_SETUP_SET' }>).setup;
    if (okYard(s))
      out.set(s.site, {
        site: s.site,
        spots: s.spots,
        gates: s.gates,
        gateMin: s.gateMin,
        movers: s.movers,
        moveMin: s.moveMin,
        by: e.actor,
        at: e.recordedAt,
      });
  }
  return out;
}

// ---------- what the site's records give ----------
export interface Records {
  arrive: number[];
  handle: number[];
  arriveOwn: boolean;
  handleOwn: boolean;
  /** recorded gate arrivals and door times found, before the threshold */
  nArrive: number;
  nHandle: number;
  /** appointments on the busiest day of the last 30, or 0 */
  busiest: number;
}
/** Arrival offsets and handling minutes from the site's gate times of the last 90 days, and its busiest recent day. */
export function fromRecords(st: DockState, site: string, now: number): Records {
  const appts = st.appts.filter((a) => a.site === site && a.start >= now - 90 * D && a.start < now);
  const arrive = appts.filter((a) => a.arrivedAt != null).map((a) => Math.round((a.arrivedAt! - a.start) / MIN));
  const handle = appts.filter((a) => a.startedAt != null && a.releasedAt != null && a.releasedAt >= a.startedAt).map((a) => Math.round((a.releasedAt! - a.startedAt!) / MIN));
  const perDay = new Map<number, number>();
  for (const a of appts) if (a.start >= now - 30 * D && a.status !== 'cancelled') perDay.set(dayStart(site, a.start), (perDay.get(dayStart(site, a.start)) ?? 0) + 1);
  const arriveOwn = arrive.length >= MIN_RECORDS,
    handleOwn = handle.length >= MIN_RECORDS;
  return {
    arrive: arriveOwn ? arrive : TYPICAL_ARRIVE,
    handle: handleOwn ? handle : TYPICAL_HANDLE,
    arriveOwn,
    handleOwn,
    nArrive: arrive.length,
    nHandle: handle.length,
    busiest: Math.max(0, ...perDay.values()),
  };
}
/** Slot starts of a day in minutes from the site's midnight. */
export const slotMinutes = (dock: DockSetup) => slotsOf(dock, 0).map((t) => Math.round(t / MIN));
/** Trucks on a peak day: the busiest recent day plus a quarter, or 9 in 10 slots with nothing recorded. */
export function peakTrucks(dock: DockSetup, rec: Pick<Records, 'busiest'>): { trucks: number; basis: 'busiest day' | 'slots' } {
  if (rec.busiest > 0)
    return {
      trucks: Math.ceil(rec.busiest * PEAK_UPLIFT),
      basis: 'busiest day',
    };
  return {
    trucks: Math.max(1, Math.round(PEAK_FILL * dock.docks * slotMinutes(dock).length)),
    basis: 'slots',
  };
}

// ---------- what-ifs ----------
export interface YardWhatIf {
  doors?: number; // doors added
  hours?: number; // receiving hours added, at the end of the day (at the start once the day reaches midnight)
  slotMin?: number; // 30, 60 or 120
  window?: number; // arrival offsets multiplied by this, 0.5 for a tighter window
}
export function applyWhatIf(dock: DockSetup, w: YardWhatIf): DockSetup {
  const out = {
    ...dock,
    docks: dock.docks + Math.max(0, Math.round(w.doors ?? 0)),
  };
  if (w.slotMin && [30, 60, 120].includes(w.slotMin)) out.slotMin = w.slotMin;
  const more = Math.max(0, Math.round(w.hours ?? 0));
  const later = Math.min(more, 24 - out.openTo);
  out.openTo += later;
  out.openFrom = Math.max(0, out.openFrom - (more - later));
  return out;
}

// ---------- one run ----------
export interface YardInputs {
  dock: DockSetup;
  yard: YardSetup;
  arrive: number[];
  handle: number[];
  trucks: number;
  /** a recorded day's appointment starts, in minutes from the site's midnight, in place of the even grid */
  slots?: number[];
}
export interface TruckRun {
  slot: number;
  arr: number;
  doorStart: number;
  release: number;
  waitMin: number;
  detentionH: number;
}
export interface YardRun {
  booked: number;
  unbooked: number;
  trucks: TruckRun[];
  gateQueuePeak: number; // trucks waiting at the gate at the worst minute
  gateWaitMin: number; // mean minutes queued before check-in
  yardPeak: number;
  waitMin: number; // mean minutes from gate arrival to start on the door
  detentionH: number; // summed
  detained: number;
  doorUse: number; // share of door minutes in receiving hours spent handling
  afterCloseMin: number; // minutes past closing until the last truck leaves
}
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r: () => number, xs: number[]) => xs[Math.min(xs.length - 1, Math.floor(r() * xs.length))];
/** The appointment grid: `n` trucks spread evenly over the day's slots, at most one per door and slot. */
export function grid(dock: DockSetup, n: number): { slots: number[]; unbooked: number } {
  const s = slotMinutes(dock);
  const cap = s.length * dock.docks;
  const booked = Math.max(0, Math.min(Math.round(n), cap));
  return {
    slots: Array.from({ length: booked }, (_, j) => s[Math.floor((j * s.length) / booked)]),
    unbooked: Math.max(0, Math.round(n) - booked),
  };
}
export function runOnce(x: YardInputs, w: YardWhatIf, seed: number): YardRun {
  const r = rng(seed);
  const dock = applyWhatIf(x.dock, w);
  const yd = x.yard;
  const open = dock.openFrom * 60,
    close = dock.openTo * 60;
  const g = x.slots ? { slots: [...x.slots].sort((a, b) => a - b), unbooked: 0 } : grid(dock, x.trucks);
  const scale = w.window ?? 1;
  const T = g.slots.map((slot) => {
    const arr = Math.max(0, Math.round(slot + pick(r, x.arrive.length ? x.arrive : [0]) * scale));
    return {
      slot,
      arr,
      handle: Math.max(1, Math.round(pick(r, x.handle.length ? x.handle : [60]))),
      gateIn: -1,
      gateDone: -1,
      toDoor: false,
      doorStart: -1,
      release: -1,
    };
  });
  const order = T.map((_, i) => i).sort((a, b) => T[a].arr - T[b].arr || a - b);
  const doorFree = Array.from({ length: dock.docks }, () => 0); // minute each door is next free
  const gateFree = Array.from({ length: Math.max(1, yd.gates) }, () => 0);
  const moverFree = Array.from({ length: Math.max(yd.moveMin > 0 ? 1 : 0, yd.movers) }, () => 0);
  const gateQ: number[] = [];
  const yardQ: number[] = []; // checked in, waiting in a spot, first come first served
  let inYard = 0; // spots taken, including trucks still checking in that were given one
  let next = 0,
    done = 0,
    gateQueuePeak = 0,
    yardPeak = 0,
    busyOpen = 0;
  const freeDoor = (m: number) => (m >= open ? doorFree.findIndex((f) => f <= m) : -1);
  const startOn = (d: number, i: number, at: number) => {
    T[i].doorStart = at;
    T[i].release = at + T[i].handle;
    doorFree[d] = T[i].release;
    busyOpen += Math.max(0, Math.min(T[i].release, close) - Math.max(at, open));
  };
  for (let m = 0; done < T.length && m < 4 * 1440; m++) {
    // 1. a free door takes the first truck waiting in the yard, moved by a mover
    while (yardQ.length) {
      const d = freeDoor(m);
      if (d < 0) break;
      let mv = -1;
      if (yd.moveMin > 0) {
        mv = moverFree.findIndex((f) => f <= m);
        if (mv < 0) break;
        moverFree[mv] = m + yd.moveMin;
      }
      const i = yardQ.shift()!;
      inYard--;
      startOn(d, i, m + yd.moveMin);
    }
    // 2. arrivals join the gate queue
    while (next < order.length && T[order[next]].arr === m) gateQ.push(order[next++]);
    // 3. a free gate lane checks in the first truck in the queue if a door or a yard spot is free for it
    while (gateQ.length) {
      const lane = gateFree.findIndex((f) => f <= m);
      if (lane < 0) break;
      const i = gateQ[0];
      const d = freeDoor(m);
      if (d >= 0) {
        T[i].toDoor = true;
        doorFree[d] = Infinity; // held for the truck while it checks in
        T[i].doorStart = d; // the door, until it starts
      } else if (inYard < yd.spots) inYard++;
      else break;
      gateQ.shift();
      T[i].gateIn = m;
      T[i].gateDone = m + yd.gateMin;
      gateFree[lane] = T[i].gateDone;
    }
    // 4. check-ins finishing: straight to the held door, or into the yard
    for (const i of order) {
      const t = T[i];
      if (t.gateDone !== m || t.release >= 0 || yardQ.includes(i)) continue;
      if (t.toDoor) startOn(t.doorStart, i, m);
      else yardQ.push(i);
    }
    gateQueuePeak = Math.max(gateQueuePeak, gateQ.length);
    yardPeak = Math.max(yardPeak, inYard);
    done = T.filter((t) => t.release >= 0 && t.release <= m).length;
  }
  const trucks: TruckRun[] = T.map((t) => ({
    slot: t.slot,
    arr: t.arr,
    doorStart: t.doorStart,
    release: t.release,
    waitMin: t.doorStart - t.arr,
    detentionH: Math.max(0, (t.release - t.arr) / 60 - dock.freeH),
  }));
  const n = Math.max(1, trucks.length);
  const lastOut = Math.max(close, ...T.map((t) => t.release));
  return {
    booked: T.length,
    unbooked: g.unbooked,
    trucks,
    gateQueuePeak,
    gateWaitMin: T.reduce((a, t) => a + (t.gateIn - t.arr), 0) / n,
    yardPeak,
    waitMin: trucks.reduce((a, t) => a + t.waitMin, 0) / n,
    detentionH: Math.round(trucks.reduce((a, t) => a + t.detentionH, 0) * 100) / 100,
    detained: trucks.filter((t) => t.detentionH > 0).length,
    doorUse: close > open ? busyOpen / (dock.docks * (close - open)) : 0,
    afterCloseMin: lastOut - close,
  };
}

// ---------- many runs ----------
export interface YardResult {
  runs: number;
  dock: DockSetup;
  booked: number;
  unbooked: number;
  gateQueuePeak: Band;
  gateWaitMin: Band;
  yardPeak: Band;
  waitMin: Band;
  detentionH: Band;
  detained: Band;
  doorUse: Band;
  afterCloseMin: Band;
}
export function simulate(x: YardInputs, w: YardWhatIf = {}, runs = RUNS): YardResult {
  const res = Array.from({ length: runs }, (_, i) => runOnce(x, w, 1000 + i * 7919));
  const b = (f: (r: YardRun) => number) => band(res.map(f));
  return {
    runs,
    dock: applyWhatIf(x.dock, w),
    booked: res[0]?.booked ?? 0,
    unbooked: res[0]?.unbooked ?? 0,
    gateQueuePeak: b((r) => r.gateQueuePeak),
    gateWaitMin: b((r) => r.gateWaitMin),
    yardPeak: b((r) => r.yardPeak),
    waitMin: b((r) => r.waitMin),
    detentionH: b((r) => r.detentionH),
    detained: b((r) => r.detained),
    doorUse: b((r) => r.doorUse),
    afterCloseMin: b((r) => r.afterCloseMin),
  };
}

// ---------- checked against recorded days (#252) ----------
//   For each of the last 30 days at a site with at least 3 trucks whose gate arrival, start on the door and
//   release are all recorded, the twin runs that day's own appointment starts (the trucks that came) with the
//   site's spread and handling, and its waiting and detention are set beside what the gate measured that day.
//   The gap is simulated (middle run) less measured; the day agrees when the measured figure sits inside the
//   simulated 10% to 90% range. In sample: the spread and handling come from the same records once there are 30
export const BT_DAYS = 30;
export const BT_MIN_TRUCKS = 3;
export const BT_MIN_DAYS = 5;
export interface BacktestDay {
  day0: number;
  trucks: number;
  measuredWaitMin: number; // mean over the day's trucks
  simWaitMin: Band;
  measuredDetentionH: number; // summed over the day's trucks
  simDetentionH: Band;
  waitGapMin: number; // simulated middle less measured
  detentionGapH: number;
  waitInside: boolean;
  detentionInside: boolean;
}
export interface Backtest {
  days: BacktestDay[];
  enough: boolean;
  /** days measured inside the simulated range, with the 95% range on the share */
  waitAgree: { k: number; n: number; value: number | null; lo: number; hi: number };
  detentionAgree: { k: number; n: number; value: number | null; lo: number; hi: number };
  /** the middle daily gap with the 10% to 90% range across days */
  waitGapMin: Band | null;
  detentionGapH: Band | null;
}
const agree = (k: number, n: number) => {
  const [lo, hi] = wilson(k, n);
  return { k, n, value: n ? k / n : null, lo, hi };
};
const inside = (v: number, b: Band) => v >= b.lo - 1e-9 && v <= b.hi + 1e-9;
export function backtest(st: DockState, site: string, now: number, yard: YardSetup, rec: Pick<Records, 'arrive' | 'handle'>, runs = RUNS): Backtest {
  const dock = st.setup.get(site);
  const byDay = new Map<number, typeof st.appts>();
  if (dock)
    for (const a of st.appts) {
      if (a.site !== site || a.arrivedAt == null || a.startedAt == null || a.releasedAt == null || a.waitH == null || a.start < now - BT_DAYS * D || a.start >= now) continue;
      const d = dayStart(site, a.start);
      byDay.set(d, [...(byDay.get(d) ?? []), a]);
    }
  const days: BacktestDay[] = [];
  for (const [day0, appts] of [...byDay].sort((a, b) => b[0] - a[0])) {
    if (appts.length < BT_MIN_TRUCKS) continue;
    const r = simulate({ dock: dock!, yard, arrive: rec.arrive, handle: rec.handle, trucks: appts.length, slots: appts.map((a) => Math.round((a.start - day0) / MIN)) }, {}, runs);
    const measuredWaitMin = (appts.reduce((s, a) => s + a.waitH!, 0) / appts.length) * 60;
    const measuredDetentionH = Math.round(appts.reduce((s, a) => s + (a.detentionH ?? 0), 0) * 100) / 100;
    days.push({
      day0,
      trucks: appts.length,
      measuredWaitMin,
      simWaitMin: r.waitMin,
      measuredDetentionH,
      simDetentionH: r.detentionH,
      waitGapMin: r.waitMin.mid - measuredWaitMin,
      detentionGapH: r.detentionH.mid - measuredDetentionH,
      waitInside: inside(measuredWaitMin, r.waitMin),
      detentionInside: inside(measuredDetentionH, r.detentionH),
    });
  }
  const n = days.length;
  return {
    days,
    enough: n >= BT_MIN_DAYS,
    waitAgree: agree(days.filter((d) => d.waitInside).length, n),
    detentionAgree: agree(days.filter((d) => d.detentionInside).length, n),
    waitGapMin: n ? band(days.map((d) => d.waitGapMin)) : null,
    detentionGapH: n ? band(days.map((d) => d.detentionGapH)) : null,
  };
}
