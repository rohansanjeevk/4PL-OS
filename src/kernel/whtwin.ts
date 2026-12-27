// Warehouse twin (#174): a site's layout with a day's work flowing through it, simulated minute by minute.
//
//   layout      docks shared by trucks in and out, staging space in pallets, rack aisles and bays with their
//               spacing, so every location has a walking distance from the dock. Entered per site; sample
//               layouts in the sandbox; a real layout or a warehouse management system later (code session)
//   steps       receive (unload a truck at a dock into staging), put away (staging to rack), pick (order
//               lines from rack), pack (an order into outbound staging) and load (outbound pallets onto a
//               truck at a dock). A step works only while people are rostered on it
//   pace        handling time per unit at each step, plus walking for put away and picking. Typical figures
//               are used until a site's own are entered or adopted from its scans (#465), and the screen says
//               so. Each unit's time varies by up to a fifth either way
//   scans       one WH_SCAN per unit done at a step, by the person who did it (the event's actor) at the scan
//               time. A site's measured pace at a step is the median time between one person's consecutive
//               scans on that step, with its 10% to 90% range; gaps over PACE_GAP_MIN are breaks and are
//               ignored, and under PACE_MIN_CASES gaps there is no measured pace and the pace in use stays.
//               Measured beside typical, never added to it (rules 9 and 10); an admin adopts it into the
//               setup, and only then does the twin use it
//   limits      a truck being unloaded or loaded holds a dock; staging holds pallets received and not yet put
//               away and packed orders not yet loaded, and when full it stops unloading and packing
//   a day       inbound trucks and outbound orders with their cut-offs: a sample day sized from the site's
//               own stock records where they exist, typical volumes otherwise. Simulated
//   results     30 runs with different random draws; each figure is the middle run with the 10% to 90%
//               range across runs: orders loaded by their cut-off, the busiest step and when its queue
//               passes an hour of work, people and dock use, staging at its fullest
//   what-ifs    another shift, more people on a step, fast movers near the dock (the busiest fifth of items
//               in the nearest fifth of locations), and a change in volume
import * as clock from './clock';
import type { KernelEvent } from './types';
import type { Position } from './inventory';
import type { FamilyId } from './eventfamily';

const H = 60; // minutes in an hour
export const RUNS = 30;
export const STEPS = ['receive', 'putaway', 'pick', 'pack', 'load'] as const;
export type Step = (typeof STEPS)[number];
export const STEP_LABEL: Record<Step, string> = { receive: 'Receive', putaway: 'Put away', pick: 'Pick', pack: 'Pack', load: 'Load' };
export const STEP_UNIT: Record<Step, string> = { receive: 'pallets', putaway: 'pallets', pick: 'lines', pack: 'orders', load: 'pallets' };

export interface WhLayout {
  docks: number;
  staging: number; // pallets
  aisles: number;
  bays: number; // per aisle, each side counted as one location per bay
  aisleM: number; // metres between aisle centres
  bayM: number; // metres per bay along an aisle
}
/** Minutes of handling per unit at each step, walking speeds, and lines picked per trip. */
export interface WhPace {
  receive: number; // per pallet
  putaway: number; // per pallet, before driving
  pick: number; // per line, before walking
  pack: number; // per order
  load: number; // per pallet
  driveMpm: number; // a truck driver's speed in metres per minute
  walkMpm: number;
  linesPerTrip: number;
}
export interface WhShift {
  label: string;
  from: number; // hour of the site's day
  to: number; // may pass 24
  people: Record<Step, number>;
}
export interface WhSetup {
  site: string;
  layout: WhLayout;
  pace: WhPace;
  /** the site's own pace figures were entered or adopted from its scans; otherwise the typical ones are used */
  paceOwn: boolean;
  shifts: WhShift[];
}
export type WhEvent =
  | { type: 'WH_SETUP_SET'; setup: WhSetup; sample?: boolean }
  /** one unit done at a step at a site, scanned by the event's actor at `at` (epoch ms); one scan, one unit */
  | { type: 'WH_SCAN'; site: string; step: Step; at: number; sample?: boolean };

/** Security-pack family of each WhEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const WH_EVENT_FAMILY: Record<WhEvent['type'], FamilyId> = {
  WH_SETUP_SET: 'warehouse',
  WH_SCAN: 'warehouse',
};

export const TYPICAL_PACE: WhPace = { receive: 3, putaway: 2, pick: 0.6, pack: 2.5, load: 2.5, driveMpm: 120, walkMpm: 60, linesPerTrip: 8 };
/** A gap between one person's scans longer than this many minutes is a break, not handling time, and is ignored. */
export const PACE_GAP_MIN = 30;
/** Gaps needed at a step before its measured pace may be adopted; below this the pace in use stays. */
export const PACE_MIN_CASES = 20;

const num = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
export function okSetup(s: WhSetup): boolean {
  const l = s?.layout,
    p = s?.pace;
  if (!s?.site || !l || !p || !Array.isArray(s.shifts) || !s.shifts.length || s.shifts.length > 4) return false;
  if (!num(l.docks, 1, 80) || !num(l.staging, 1, 20000) || !num(l.aisles, 1, 200) || !num(l.bays, 1, 400) || !num(l.aisleM, 1, 20) || !num(l.bayM, 0.5, 10)) return false;
  for (const k of STEPS) if (!num(p[k], 0.05, 120)) return false;
  if (!num(p.driveMpm, 10, 400) || !num(p.walkMpm, 10, 200) || !num(p.linesPerTrip, 1, 60)) return false;
  return s.shifts.every((x) => num(x.from, 0, 23) && num(x.to, x.from + 1, x.from + 24) && x.to - x.from <= 12 && STEPS.every((k) => num(x.people?.[k], 0, 500)));
}
export function projectWh(events: KernelEvent[]): { setups: Map<string, WhSetup & { by: string; at: number }>; hasSample: boolean } {
  const setups = new Map<string, WhSetup & { by: string; at: number }>();
  let hasSample = false;
  for (const e of events) {
    if (e.type !== 'WH_SETUP_SET') continue;
    const x = e as Extract<KernelEvent, { type: 'WH_SETUP_SET' }>;
    if (!okSetup(x.setup)) continue;
    if (x.sample) hasSample = true;
    setups.set(x.setup.site, { ...x.setup, by: e.actor, at: e.recordedAt });
  }
  return { setups, hasSample };
}

// ---------- distances ----------
/** Walking distance from the dock to every location, nearest first. */
export function distances(l: WhLayout): number[] {
  const out: number[] = [];
  for (let a = 0; a < l.aisles; a++) for (let b = 0; b < l.bays; b++) out.push(a * l.aisleM + (b + 0.5) * l.bayM + 4);
  return out.sort((x, y) => x - y);
}
const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length);
/**
 * Average distance from the dock to where a pick happens. Random slotting: the mean over all locations. Fast
 * movers near the dock: the busiest fifth of items in the nearest fifth of locations, taking `fastShare` of the
 * picks (80% unless the site's own records say otherwise).
 */
export function pickDistance(l: WhLayout, nearDock: boolean, fastShare = 0.8): number {
  const d = distances(l);
  if (!nearDock) return mean(d);
  const cut = Math.max(1, Math.round(d.length / 5));
  return fastShare * mean(d.slice(0, cut)) + (1 - fastShare) * mean(d.slice(cut));
}

// ---------- the day ----------
export interface Truck {
  at: number; // minute of the site's day the truck reaches the gate
  pallets: number;
}
export interface Order {
  at: number; // minute the order is released to the floor
  lines: number;
  pallets: number;
  cutoff: number; // minute it must be loaded by
}
export interface Day {
  trucks: Truck[];
  orders: Order[];
  /** share of picks on the busiest fifth of items: from the site's records, or the 80% rule */
  fastShare: number;
  basis: 'site records' | 'typical volumes';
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
/**
 * A sample day: `linesPerDay` order lines in orders of 2 to 12 lines released from 06:00 to 18:00 with cut-offs
 * at 14:00, 18:00 and 22:00, and inbound pallets on trucks of 20 to 30 from 06:00 to 20:00. Sized from the site's
 * own dispatches where the caller has them. Simulated.
 */
export function sampleDay(linesPerDay: number, palletsIn: number, seed = 1, fastShare = 0.8, basis: Day['basis'] = 'typical volumes'): Day {
  const r = rng(seed);
  const orders: Order[] = [];
  let left = Math.max(1, Math.round(linesPerDay));
  while (left > 0) {
    const lines = Math.min(left, 2 + Math.floor(r() * 11));
    left -= lines;
    const at = Math.round(6 * H + r() * 12 * H);
    const cutoff = at < 10 * H ? 14 * H : at < 14 * H ? 18 * H : 22 * H;
    orders.push({ at, lines, pallets: Math.max(1, Math.round(lines / 6)), cutoff });
  }
  const trucks: Truck[] = [];
  let inLeft = Math.max(0, Math.round(palletsIn));
  while (inLeft > 0) {
    const p = Math.min(inLeft, 20 + Math.floor(r() * 11));
    inLeft -= p;
    trucks.push({ at: Math.round(6 * H + r() * 14 * H), pallets: p });
  }
  return { trucks: trucks.sort((a, b) => a.at - b.at), orders: orders.sort((a, b) => a.at - b.at), fastShare, basis };
}

/** Units in an order line and in an inbound pallet, used to size a day from stock records. Assumptions, stated on screen. */
export const UNITS_PER_LINE = 12;
export const UNITS_PER_PALLET = 48;
export const TYPICAL_DAY = { lines: 2400, pallets: 300 };
/** Below this many order lines a day, a site's records are too thin to size a day and typical volumes are used. */
export const MIN_RECORD_LINES = 200;
/**
 * The day's volume at a site from its stock records (#127): order lines from the recent rate of dispatch, inbound
 * pallets from what is on its way over the next week, and the share of picks on the busiest fifth of items. Typical
 * volumes where the site has no records.
 */
export function volumeFrom(positions: Position[], site: string): { lines: number; pallets: number; fastShare: number; basis: Day['basis'] } {
  const mine = positions.filter((p) => p.site === site && p.daily != null && p.daily > 0);
  if (mine.length < 3) return { ...TYPICAL_DAY, fastShare: 0.8, basis: 'typical volumes' };
  const daily = mine.map((p) => p.daily!).sort((a, b) => b - a);
  const total = daily.reduce((a, b) => a + b, 0);
  const top = daily.slice(0, Math.max(1, Math.round(daily.length / 5))).reduce((a, b) => a + b, 0);
  const inbound = mine.reduce((a, p) => a + p.inbound.filter((x) => x.at - clock.now() <= 7 * 864e5).reduce((b, x) => b + x.qty, 0), 0);
  const fastShare = Math.min(0.95, Math.max(0.2, top / total));
  const lines = Math.round(total / UNITS_PER_LINE);
  // records too thin to size a working day: typical volumes, keeping the site's own mix of busy and slow items
  if (lines < MIN_RECORD_LINES) return { ...TYPICAL_DAY, fastShare, basis: 'typical volumes' };
  return { lines, pallets: Math.max(4, Math.round(Math.max(inbound / 7, total) / UNITS_PER_PALLET)), fastShare, basis: 'site records' };
}

// ---------- what-ifs ----------
export interface WhatIf {
  extraShift?: boolean; // a second copy of the first shift, starting when the last one ends
  more?: Partial<Record<Step, number>>; // people added on every shift
  nearDock?: boolean;
  volume?: number; // multiplier, 1 = as planned
  /** an average walk to a pick worked out elsewhere, such as from a slotting (#175); overrides nearDock */
  pickM?: number;
}
export function applyWhatIf(s: WhSetup, w: WhatIf): WhSetup {
  let shifts = s.shifts.map((x) => ({ ...x, people: { ...x.people } }));
  if (w.extraShift) {
    const last = Math.max(...shifts.map((x) => x.to));
    const len = shifts[0].to - shifts[0].from;
    if (last + len <= 36) shifts.push({ label: 'Added shift', from: last, to: last + len, people: { ...shifts[0].people } });
  }
  if (w.more) shifts = shifts.map((x) => ({ ...x, people: Object.fromEntries(STEPS.map((k) => [k, Math.max(0, x.people[k] + (w.more![k] ?? 0))])) as Record<Step, number> }));
  return { ...s, shifts };
}
export function scaleDay(d: Day, f: number, seed = 1): Day {
  if (Math.abs(f - 1) < 1e-9) return d;
  const r = rng(seed * 7 + 3);
  const pick = <T,>(xs: T[]) => {
    if (f < 1) return xs.filter(() => r() < f);
    const out = [...xs];
    const extra = Math.round(xs.length * (f - 1));
    for (let i = 0; i < extra; i++) out.push({ ...xs[Math.floor(r() * xs.length)] });
    return out;
  };
  return { ...d, trucks: pick(d.trucks).sort((a, b) => a.at - b.at), orders: pick(d.orders).sort((a, b) => a.at - b.at) };
}

// ---------- one run ----------
export interface RunResult {
  ordersOnTime: number;
  ordersDone: number;
  orders: number;
  late: number; // loaded after cut-off or not loaded by the end of the horizon
  /** minutes each step's people were busy over the minutes they were rostered */
  busy: Record<Step, number>;
  /** the most work waiting at each step, in hours of that step's work at its rostered pace */
  peakQueueH: Record<Step, number>;
  /** first minute each step had more than an hour of work waiting; undefined if never */
  overHourAt: Partial<Record<Step, number>>;
  dockBusy: number; // share of dock-minutes in use over the working hours
  stagingPeak: number; // pallets
  stagingFullMin: number; // minutes unloading waited for staging space
  truckWaitMin: number; // median minutes a truck waited for a dock
  throughput: Record<Step, number[]>; // units done per hour
}
interface Job {
  w: number; // minutes of work left
  unit: number; // units it stands for
  o?: number; // order index
}
/** Pallets an outbound truck takes; a truck is loaded for one cut-off and holds a dock while it is. */
export const TRUCK_PALLETS = 26;
/** People rostered on a step at minute `m` of the day (a shift may run past midnight, into minutes beyond 24 hours). */
const peopleAt = (s: WhSetup, step: Step, m: number) => s.shifts.reduce((n, x) => n + (m >= x.from * H && m < x.to * H ? x.people[step] : 0), 0);
export function runOnce(s: WhSetup, d: Day, w: WhatIf, seed: number): RunResult {
  const r = rng(seed);
  const vary = () => 0.8 + r() * 0.4;
  const p = s.pace;
  const pickD = w.pickM ?? pickDistance(s.layout, !!w.nearDock, d.fastShare);
  const meanD = mean(distances(s.layout));
  const end = Math.max(24 * H, ...s.shifts.map((x) => x.to * H)) + 2 * H;
  const q: Record<Step, Job[]> = { receive: [], putaway: [], pick: [], pack: [], load: [] };
  const busyMin: Record<Step, number> = { receive: 0, putaway: 0, pick: 0, pack: 0, load: 0 };
  const rostered: Record<Step, number> = { receive: 0, putaway: 0, pick: 0, pack: 0, load: 0 };
  const peak: Record<Step, number> = { receive: 0, putaway: 0, pick: 0, pack: 0, load: 0 };
  const over: Partial<Record<Step, number>> = {};
  const thr: Record<Step, number[]> = { receive: [], putaway: [], pick: [], pack: [], load: [] };
  const linesLeft = d.orders.map((o) => o.lines);
  const doneAt: (number | undefined)[] = d.orders.map(() => undefined);
  // trucks wait at the gate for a dock; an inbound truck holds a dock until it is unloaded
  const gate: { t: number; pallets: number }[] = [];
  let ti = 0,
    oi = 0;
  const atDock: { left: number }[] = [];
  // outbound trucks being loaded, one per cut-off at a time: pallets on board and whether it holds a dock
  const outTruck = new Map<number, number>();
  const docksOut = () => outTruck.size;
  let staging = 0,
    stagingPeak = 0,
    stagingFull = 0,
    dockMin = 0,
    workMin = 0;
  const waits: number[] = [];
  const perPallet = (step: Step) => (step === 'putaway' ? p.putaway + (2 * meanD) / p.driveMpm : p[step]);
  const perLine = p.pick + (2 * pickD) / p.walkMpm / p.linesPerTrip;
  for (let m = 0; m < end; m++) {
    while (ti < d.trucks.length && d.trucks[ti].at <= m) gate.push({ t: d.trucks[ti].at, pallets: d.trucks[ti++].pallets });
    while (oi < d.orders.length && d.orders[oi].at <= m) {
      const o = d.orders[oi];
      for (let i = 0; i < o.lines; i++) q.pick.push({ w: perLine * vary(), unit: 1, o: oi });
      oi++;
    }
    // docks: trucks in, then orders waiting to load take what is free
    while (gate.length && atDock.length + docksOut() < s.layout.docks) {
      const g = gate.shift()!;
      waits.push(m - g.t);
      atDock.push({ left: g.pallets });
      for (let i = 0; i < g.pallets; i++) q.receive.push({ w: p.receive * vary(), unit: 1 });
    }
    const anyone = STEPS.some((k) => peopleAt(s, k, m) > 0);
    if (anyone) {
      workMin++;
      dockMin += Math.min(s.layout.docks, atDock.length + docksOut());
    }
    for (const step of STEPS) {
      const n = peopleAt(s, step, m);
      rostered[step] += n;
      let cap = n;
      const jobs = q[step];
      while (cap > 1e-9 && jobs.length) {
        const j = jobs[0];
        if (step === 'receive' && staging >= s.layout.staging) {
          stagingFull++;
          break; // nowhere to put it
        }
        // a packed order needs room in staging for its pallets until they are loaded
        if (step === 'pack' && j.o != null && staging + d.orders[j.o].pallets > s.layout.staging) break;
        const wave = j.o != null ? d.orders[j.o].cutoff : 0;
        if (step === 'load' && !outTruck.has(wave)) {
          if (atDock.length + docksOut() >= s.layout.docks) break; // waits for a dock
          outTruck.set(wave, 0);
        }
        const used = Math.min(cap, j.w);
        j.w -= used;
        cap -= used;
        busyMin[step] += used;
        if (j.w > 1e-9) continue;
        jobs.shift();
        const h = Math.floor(m / H);
        thr[step][h] = (thr[step][h] ?? 0) + j.unit;
        if (step === 'receive') {
          staging++;
          const t = atDock.find((x) => x.left > 0);
          if (t) t.left--;
          q.putaway.push({ w: perPallet('putaway') * vary(), unit: 1 });
        } else if (step === 'putaway') staging--;
        else if (step === 'pick' && j.o != null) {
          if (--linesLeft[j.o] === 0) q.pack.push({ w: p.pack * vary(), unit: 1, o: j.o });
        } else if (step === 'pack' && j.o != null) {
          staging += d.orders[j.o].pallets;
          for (let i = 0; i < d.orders[j.o].pallets; i++) q.load.push({ w: p.load * vary(), unit: 1, o: j.o });
        } else if (step === 'load' && j.o != null) {
          staging--;
          if (!q.load.some((x) => x.o === j.o)) doneAt[j.o] = m;
          const n2 = (outTruck.get(wave) ?? 0) + 1;
          // the truck leaves when full, or when nothing more for its cut-off is waiting to load
          if (n2 >= TRUCK_PALLETS || !q.load.some((x) => x.o != null && d.orders[x.o].cutoff === wave)) outTruck.delete(wave);
          else outTruck.set(wave, n2);
        }
      }
      // a truck that has been fully received leaves its dock
      for (let i = atDock.length - 1; i >= 0; i--) if (atDock[i].left === 0) atDock.splice(i, 1);
      const waitingH = jobs.reduce((t, j) => t + j.w, 0) / Math.max(1, n || peopleAtAny(s, step)) / H;
      peak[step] = Math.max(peak[step], waitingH);
      if (waitingH > 1 && over[step] == null && n > 0) over[step] = m;
    }
    stagingPeak = Math.max(stagingPeak, staging);
  }
  const onTime = d.orders.filter((o, i) => doneAt[i] != null && doneAt[i]! <= o.cutoff).length;
  const done = doneAt.filter((x) => x != null).length;
  waits.sort((a, b) => a - b);
  return {
    ordersOnTime: onTime,
    ordersDone: done,
    orders: d.orders.length,
    late: d.orders.length - onTime,
    busy: Object.fromEntries(STEPS.map((k) => [k, rostered[k] ? busyMin[k] / rostered[k] : 0])) as Record<Step, number>,
    peakQueueH: peak,
    overHourAt: over,
    dockBusy: workMin ? dockMin / (workMin * s.layout.docks) : 0,
    stagingPeak,
    stagingFullMin: stagingFull,
    truckWaitMin: waits.length ? waits[Math.floor(waits.length / 2)] : 0,
    throughput: thr,
  };
}
/** People on a step on any shift, for expressing a queue in hours when nobody is on right now. */
const peopleAtAny = (s: WhSetup, step: Step) => Math.max(1, ...s.shifts.map((x) => x.people[step]));

// ---------- many runs ----------
export interface Band {
  mid: number;
  lo: number;
  hi: number;
}
export const band = (xs: number[]): Band => {
  const s = [...xs].sort((a, b) => a - b);
  const at = (p: number) => s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))];
  return { mid: at(0.5), lo: at(0.1), hi: at(0.9) };
};
// ---------- a site's measured pace from its scans (#465) ----------
export interface StepPace {
  step: Step;
  scans: number; // units scanned at the site on this step
  people: number; // people who scanned them
  cases: number; // gaps between one person's consecutive scans that count (over PACE_GAP_MIN ignored)
  /** minutes per unit: the median gap, with its 10% to 90% range; absent with no gaps */
  median?: number;
  lo?: number;
  hi?: number;
  /** enough gaps to adopt; below this the pace in use stays and the screen says so */
  enough: boolean;
}
/**
 * Each step's measured pace at a site, from WH_SCAN events: the time between consecutive scans by the same
 * person on the same step, gaps over PACE_GAP_MIN ignored as breaks. Sample scans and the simulator's own
 * writes never count: a measured figure rests on real scans only. One scan is assumed to stand for one unit
 * of the step (a pallet, a line or an order), so a gap is that unit's handling time, walking included where
 * the step walks; the twin still adds its own walking for put away and picking, as it does for entered pace.
 */
export function sitePace(events: readonly KernelEvent[], site: string): Record<Step, StepPace> {
  const times = new Map<string, number[]>(); // step|person -> scan times
  const scans: Record<Step, number> = { receive: 0, putaway: 0, pick: 0, pack: 0, load: 0 };
  const people: Record<Step, Set<string>> = { receive: new Set(), putaway: new Set(), pick: new Set(), pack: new Set(), load: new Set() };
  for (const e of events) {
    if (e.type !== 'WH_SCAN' || e.site !== site || e.sample || !STEPS.includes(e.step) || !Number.isFinite(e.at)) continue;
    if (!e.actor || e.actor === 'sim' || e.actor === 'system') continue;
    scans[e.step]++;
    people[e.step].add(e.actor);
    const k = `${e.step}|${e.actor}`;
    const list = times.get(k) ?? [];
    list.push(e.at);
    times.set(k, list);
  }
  const gaps: Record<Step, number[]> = { receive: [], putaway: [], pick: [], pack: [], load: [] };
  for (const [k, list] of times) {
    const step = k.slice(0, k.indexOf('|')) as Step;
    list.sort((a, b) => a - b);
    for (let i = 1; i < list.length; i++) {
      const gapMin = (list[i] - list[i - 1]) / 60000;
      if (gapMin > 0 && gapMin <= PACE_GAP_MIN) gaps[step].push(gapMin);
    }
  }
  return Object.fromEntries(
    STEPS.map((step) => {
      const g = gaps[step];
      const b = g.length ? band(g) : undefined;
      return [step, { step, scans: scans[step], people: people[step].size, cases: g.length, median: b?.mid, lo: b?.lo, hi: b?.hi, enough: g.length >= PACE_MIN_CASES }];
    }),
  ) as Record<Step, StepPace>;
}
/**
 * The setup with each step's measured median adopted where there are enough gaps, for an admin to save as a
 * WH_SETUP_SET (the typed-in pace path; a separate admin-only adoption event needs a database migration).
 * Steps below the minimum, or with a median outside the pace a setup may hold, keep the pace in use.
 */
export function adoptMeasuredPace(setup: WhSetup, pace: Record<Step, StepPace>): { setup: WhSetup; adopted: Step[]; kept: Step[] } {
  const next = { ...setup.pace };
  const adopted: Step[] = [];
  const kept: Step[] = [];
  for (const step of STEPS) {
    const m = pace[step]?.enough ? pace[step].median : undefined;
    if (m != null && m >= 0.05 && m <= 120) {
      next[step] = Math.round(m * 1000) / 1000;
      adopted.push(step);
    } else kept.push(step);
  }
  return { setup: { ...setup, pace: next, paceOwn: setup.paceOwn || adopted.length > 0 }, adopted, kept };
}
export interface TwinResult {
  runs: number;
  orders: number;
  trucks: number;
  onTime: Band; // share of orders loaded by their cut-off
  late: Band;
  busy: Record<Step, Band>;
  peakQueueH: Record<Step, Band>;
  /** the step most often the busiest across runs, and in how many runs */
  bottleneck: { step: Step; runs: number };
  /** the median minute its queue first passed an hour of work, if it did in most runs */
  overHourAt?: number;
  dockBusy: Band;
  stagingPeak: Band;
  stagingFullMin: Band;
  truckWaitMin: Band;
  throughput: Record<Step, number[]>; // median units per hour
  pickDistanceM: number;
}
export function simulate(s: WhSetup, day: Day, w: WhatIf = {}, runs = RUNS): TwinResult {
  const setup = applyWhatIf(s, w);
  const d = scaleDay(day, w.volume ?? 1);
  const res = Array.from({ length: runs }, (_, i) => runOnce(setup, d, w, 1000 + i * 7919));
  const busiest = res.map((r) => STEPS.reduce((b, k) => (r.peakQueueH[k] > r.peakQueueH[b] ? k : b), STEPS[0]));
  const counts = new Map<Step, number>();
  for (const b of busiest) counts.set(b, (counts.get(b) ?? 0) + 1);
  const [step, n] = [...counts].sort((a, b) => b[1] - a[1])[0];
  const overs = res.map((r) => r.overHourAt[step]).filter((x): x is number => x != null);
  const hours = Math.max(...res.map((r) => Math.max(0, ...STEPS.map((k) => r.throughput[k].length))));
  return {
    runs,
    orders: d.orders.length,
    trucks: d.trucks.length,
    onTime: band(res.map((r) => (r.orders ? r.ordersOnTime / r.orders : 1))),
    late: band(res.map((r) => r.late)),
    busy: Object.fromEntries(STEPS.map((k) => [k, band(res.map((r) => r.busy[k]))])) as Record<Step, Band>,
    peakQueueH: Object.fromEntries(STEPS.map((k) => [k, band(res.map((r) => r.peakQueueH[k]))])) as Record<Step, Band>,
    bottleneck: { step, runs: n },
    overHourAt: overs.length * 2 > runs ? band(overs).mid : undefined,
    dockBusy: band(res.map((r) => r.dockBusy)),
    stagingPeak: band(res.map((r) => r.stagingPeak)),
    stagingFullMin: band(res.map((r) => r.stagingFullMin)),
    truckWaitMin: band(res.map((r) => r.truckWaitMin)),
    throughput: Object.fromEntries(STEPS.map((k) => [k, Array.from({ length: hours }, (_, h) => band(res.map((r) => r.throughput[k][h] ?? 0)).mid)])) as Record<Step, number[]>,
    pickDistanceM: w.pickM ?? pickDistance(setup.layout, !!w.nearDock, d.fastShare),
  };
}

// ---------- sample setups for the sandbox ----------
/** A made-up layout and roster sized for the day's volume: two shifts, people per step to roughly match. Sandbox only. */
export function sampleSetup(site: string, linesPerDay: number, palletsIn: number, i = 0): WhSetup {
  // enough people to keep each step about three quarters busy over the day
  const per = (units: number, minPer: number, hours: number) => Math.max(1, Math.ceil((units * minPer) / (hours * H) / 0.75));
  const lines = linesPerDay / 2,
    pallets = palletsIn / 2;
  const people: Record<Step, number> = { receive: per(pallets, 3, 8), putaway: per(pallets, 4, 8), pick: per(lines, 1.4, 8), pack: per(lines / 7, 2.5, 8), load: per((lines / 7) * 1.3, 2.5, 8) };
  // one step left short on purpose, so the twin has something to find
  const short = STEPS[(i + 2) % STEPS.length];
  people[short] = Math.max(1, Math.floor(people[short] * 0.6));
  return {
    site,
    layout: { docks: 4 + (i % 3) * 2, staging: Math.round(Math.max(60, palletsIn / 3) / 10) * 10, aisles: 10 + (i % 4) * 4, bays: 30 + (i % 3) * 10, aisleM: 4, bayM: 1.4 },
    pace: { ...TYPICAL_PACE },
    paceOwn: false,
    shifts: [
      { label: 'Morning', from: 6, to: 14, people },
      { label: 'Afternoon', from: 14, to: 22, people: { ...people } },
    ],
  };
}
