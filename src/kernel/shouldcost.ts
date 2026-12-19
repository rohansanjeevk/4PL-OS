// Should-cost estimate per lane and truck (#407): what a truck trip ought to cost from its inputs, as a fair-price
// check beside a contracted rate or a tender bid, and to show which part of a rate is fuel, tolls or the driver.
//
// One trip, loaded one way, in rupees:
//
//   distance        the lane's road legs (#370), or the leg a rate card or tender lane names: road km routed on the
//                   road network where it covers both places (#536), otherwise great-circle × a road factor (an assumption)
//   fuel            distance ÷ the truck's mileage (km per litre) × the diesel price. The diesel price is the same
//                   input as the fuel clauses on rate cards (#387, DIESEL_PRICE_SET, one definition): a price entered
//                   for the place the trip starts at, otherwise the one weekly price, from the latest week entered no
//                   more than `dieselMaxAgeDays` before the trip
//   tolls           entered per lane (from, to) and truck, with the number of plazas and the day the fees were
//                   checked; typed in or imported from a sheet (TOLLS_SET). Never guessed: a lane without one is
//                   listed as missing
//   driver          days on the road (distance ÷ the daily running figure, rounded up, plus handling days) × the
//                   driver's wage and allowance a day
//   wear            distance × maintenance and tyres a km
//   empty return    a share of the running cost above (fuel, tolls, driver, wear), for getting the truck back
//   margin          the transporter's margin on all of the above
//
// Every input has a stated default an admin can change (SHOULD_COST_SET). The estimate lists every input and
// assumption; a missing input is listed and the estimate then has no total (rule 7). It is an estimate: it is shown
// beside measured or contracted figures and never added to them (rule 10). Cost and margin are internal (rule 11).
import { ROAD_KM, ROAD_KM_SOURCE } from './roadkm.gen';
import type { KernelEvent } from './types';
import { LOC } from './ref';
import { km as greatCircleKm } from './places';
import { resolveLocation } from './intake';
import { missingFields, sheetDate, toRecords, type RowError, type SheetMapping } from './sheets';
import { projectDiesel, projectPlaceDiesel, weekLabel, weekStart, type DieselEntry } from './surcharges';

const D = 864e5;

// ---------- trucks and inputs ----------
/** The road truck types the load builder uses (orders.ts), the ones a toll and an estimate are kept for. */
export const TRUCKS = ['Tata 407 (2.5 t)', '20 ft SXL (7 t)', '32 ft MXL (15 t)'] as const;
export type Truck = (typeof TRUCKS)[number];
/** A rate or tender for "any truck" is estimated for this one, and says so. */
export const DEFAULT_TRUCK: Truck = '32 ft MXL (15 t)';
export const isTruck = (t: string): t is Truck => (TRUCKS as readonly string[]).includes(t);

export interface TruckInputs {
  /** km per litre of diesel, loaded */
  kmPerL: number;
  /** driver's wage, ₹ a day */
  wagePerDay: number;
  /** driver's allowance (food, stay), ₹ a day */
  allowancePerDay: number;
  /** maintenance, ₹ a km */
  maintPerKm: number;
  /** tyres, ₹ a km */
  tyresPerKm: number;
}
export interface ShouldCostInputs {
  trucks: Record<Truck, TruckInputs>;
  /** road km for each great-circle km */
  roadFactor: number;
  /** km a truck runs in a day */
  kmPerDay: number;
  /** days for loading and unloading, added to the running days */
  handlingDays: number;
  /** % of the running cost for getting the truck back */
  emptyReturnPct: number;
  /** the transporter's margin, % */
  marginPct: number;
  /** the oldest diesel price used, in days before the trip */
  dieselMaxAgeDays: number;
}
/** Stated defaults: typical Indian full-truckload figures, assumed, not measured. An admin replaces them. */
export const DEFAULT_INPUTS: ShouldCostInputs = {
  trucks: {
    'Tata 407 (2.5 t)': { kmPerL: 10, wagePerDay: 700, allowancePerDay: 400, maintPerKm: 1.5, tyresPerKm: 0.6 },
    '20 ft SXL (7 t)': { kmPerL: 6.5, wagePerDay: 850, allowancePerDay: 450, maintPerKm: 2.5, tyresPerKm: 1.2 },
    '32 ft MXL (15 t)': { kmPerL: 4.5, wagePerDay: 1000, allowancePerDay: 500, maintPerKm: 3.5, tyresPerKm: 2 },
  },
  roadFactor: 1.3,
  kmPerDay: 400,
  handlingDays: 1,
  emptyReturnPct: 35,
  marginPct: 10,
  dieselMaxAgeDays: 28,
};
export const INPUT_LABEL: Record<Exclude<keyof ShouldCostInputs, 'trucks'>, string> = {
  roadFactor: 'Road km per straight-line km',
  kmPerDay: 'Km a day',
  handlingDays: 'Days to load and unload',
  emptyReturnPct: 'Empty return, % of running cost',
  marginPct: 'Transporter margin, %',
  dieselMaxAgeDays: 'Oldest diesel price used, days',
};
export const TRUCK_LABEL: Record<keyof TruckInputs, string> = {
  kmPerL: 'Km per litre',
  wagePerDay: 'Driver wage ₹ a day',
  allowancePerDay: 'Driver allowance ₹ a day',
  maintPerKm: 'Maintenance ₹ a km',
  tyresPerKm: 'Tyres ₹ a km',
};
const RANGE: Record<Exclude<keyof ShouldCostInputs, 'trucks'>, [number, number]> = {
  roadFactor: [1, 2.5],
  kmPerDay: [50, 1200],
  handlingDays: [0, 5],
  emptyReturnPct: [0, 100],
  marginPct: [0, 50],
  dieselMaxAgeDays: [1, 120],
};
const TRUCK_RANGE: Record<keyof TruckInputs, [number, number]> = {
  kmPerL: [1, 30],
  wagePerDay: [0, 20000],
  allowancePerDay: [0, 20000],
  maintPerKm: [0, 100],
  tyresPerKm: [0, 100],
};
const fin = (v: unknown, [lo, hi]: [number, number]): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

/** What is wrong with a set of inputs, in plain words; the screen refuses to save inputs with any. */
export function inputErrors(x: ShouldCostInputs): string[] {
  const out: string[] = [];
  for (const k of Object.keys(RANGE) as (keyof typeof RANGE)[]) if (!fin(x[k], RANGE[k])) out.push(`${INPUT_LABEL[k]}: between ${RANGE[k][0]} and ${RANGE[k][1].toLocaleString('en-IN')}.`);
  for (const t of TRUCKS) {
    const v = x.trucks?.[t];
    for (const k of Object.keys(TRUCK_RANGE) as (keyof TruckInputs)[]) if (!fin(v?.[k], TRUCK_RANGE[k])) out.push(`${t}, ${TRUCK_LABEL[k].toLowerCase()}: between ${TRUCK_RANGE[k][0]} and ${TRUCK_RANGE[k][1].toLocaleString('en-IN')}.`);
  }
  return out;
}

// ---------- tolls ----------
export interface TollEntry {
  from: string;
  to: string;
  truck: Truck;
  /** total toll for one trip, ₹ */
  inrPerTrip: number;
  /** toll plazas on the way */
  plazas?: number;
  /** the day the fees were looked up */
  checkedAt: number;
}
export interface TollState extends TollEntry {
  by: string;
  at: number;
  via: string;
}
export type ShouldCostEvent = { type: 'SHOULD_COST_SET'; inputs: ShouldCostInputs } | { type: 'TOLLS_SET'; tolls: TollEntry[]; via: string };
export const tollKey = (from: string, to: string, truck: string) => `${from}|${to}|${truck}`;
export function tollErrors(t: TollEntry): string[] {
  const out: string[] = [];
  if (!t.from || !LOC[t.from]) out.push('Choose a known place it starts at.');
  if (!t.to || !LOC[t.to]) out.push('Choose a known place it ends at.');
  if (t.from && t.from === t.to) out.push('The start and end are the same place.');
  if (!isTruck(t.truck)) out.push('Choose a truck type.');
  if (!fin(t.inrPerTrip, [0, 1e6])) out.push('The toll is ₹ a trip, 0 or more.');
  if (t.plazas != null && !(Number.isInteger(t.plazas) && t.plazas >= 0 && t.plazas <= 200)) out.push('Plazas is a whole number up to 200.');
  if (!fin(t.checkedAt, [0, 4e12])) out.push('Enter the day the fees were checked.');
  return out;
}

// ---------- the projection ----------
export interface CostInputState {
  inputs: ShouldCostInputs;
  /** who set the inputs, when; absent while the defaults stand */
  setBy?: string;
  setAt?: number;
  tolls: Map<string, TollState>;
  /** the one weekly diesel price, the same map the fuel clauses read (#387) */
  diesel: Map<number, DieselEntry>;
  /** prices for one place and week, `place|weekStart` */
  placeDiesel: Map<string, DieselEntry & { place: string }>;
}
type Ev = { type: string; actor: string; recordedAt: number };
/** Inputs, tolls and diesel prices from the event log: the latest valid entry wins. */
export function projectCostInputs(events: Iterable<Ev>): CostInputState {
  const list = [...events];
  const st: CostInputState = { inputs: DEFAULT_INPUTS, tolls: new Map(), diesel: projectDiesel(list), placeDiesel: projectPlaceDiesel(list) };
  for (const e of list) {
    if (e.type === 'SHOULD_COST_SET') {
      const x = e as Ev & Partial<Extract<ShouldCostEvent, { type: 'SHOULD_COST_SET' }>>;
      if (x.inputs && !inputErrors(x.inputs).length) Object.assign(st, { inputs: x.inputs, setBy: e.actor, setAt: e.recordedAt });
    } else if (e.type === 'TOLLS_SET') {
      const x = e as Ev & Partial<Extract<ShouldCostEvent, { type: 'TOLLS_SET' }>>;
      for (const t of x.tolls ?? []) if (t && !tollErrors(t).length) st.tolls.set(tollKey(t.from, t.to, t.truck), { ...t, by: e.actor, at: e.recordedAt, via: String(x.via ?? 'Typed in').slice(0, 120) });
    }
  }
  return st;
}

/** The inputs seam (registered in kernel/sources.ts as `sources.costInputs`). Today: typed in or imported from a
 *  sheet, as events. An official diesel or toll feed, if its terms allow automated use, would be a new provider here. */
export interface CostInputFeed {
  id: string;
  label: string;
  read(events: KernelEvent[]): CostInputState;
}
let memo: { ev: KernelEvent[]; st: CostInputState } | null = null;
export const manualCostInputs: CostInputFeed = {
  id: 'manual',
  label: 'Typed in or imported from a sheet; no outside feed',
  read(events) {
    if (memo?.ev !== events) memo = { ev: events, st: projectCostInputs(events) };
    return memo.st;
  },
};

// ---------- the estimate ----------
export interface CostLine {
  key: 'fuel' | 'tolls' | 'driver' | 'wear' | 'empty' | 'margin';
  label: string;
  inr: number;
  /** how it was worked out, with every input */
  how: string;
}
export interface Estimate {
  truck: Truck;
  km: number | null;
  days: number | null;
  lines: CostLine[];
  /** inputs and assumptions, in words */
  assumptions: string[];
  /** inputs not on record; with any, there is no total */
  missing: string[];
  /** the estimate a trip, ₹; null while an input is missing */
  total: number | null;
  /** the lines worked out so far, ₹ */
  partial: number;
  /** the largest part of the estimate and its share */
  driver: { label: string; share: number } | null;
}
export interface CostLeg {
  from: string;
  to: string;
}
const r0 = (v: number) => Math.round(v);
const inr = (v: number) => `₹${r0(v).toLocaleString('en-IN')}`;
const placeName = (id: string) => LOC[id]?.name ?? id;
const LINE_LABEL: Record<CostLine['key'], string> = { fuel: 'Fuel', tolls: 'Tolls', driver: 'Driver', wear: 'Maintenance and tyres', empty: 'Empty return', margin: 'Transporter margin' };

/** The diesel price for a trip starting at `place` at `at`, from the latest week with a price no more than the
 *  allowed age before: the place's own price for that week, else the weekly one. */
export function dieselForTrip(st: Pick<CostInputState, 'diesel' | 'placeDiesel'>, place: string, at: number, maxAgeDays: number): { inrPerL: number; weekStart: number; place?: string } | null {
  // the latest week with a price; within that week, the place's own price first
  for (let ws = weekStart(at); ws >= weekStart(at - maxAgeDays * D); ws = weekStart(ws - D)) {
    const p = st.placeDiesel.get(`${place}|${ws}`);
    if (p) return { inrPerL: p.inrPerL, weekStart: ws, place };
    const n = st.diesel.get(ws);
    if (n) return { inrPerL: n.inrPerL, weekStart: ws };
  }
  return null;
}

/** The road distance of one leg, km: routed on the road network where it covers both places (#536), otherwise
 * great-circle × the road factor; null for a place not on record. */
export function legKm(leg: CostLeg, roadFactor: number): number | null {
  const a = LOC[leg.from],
    b = LOC[leg.to];
  if (!a || !b) return null;
  if (leg.from === leg.to) return 0;
  const routed = ROAD_KM[leg.from < leg.to ? `${leg.from}|${leg.to}` : `${leg.to}|${leg.from}`];
  return routed ?? greatCircleKm(a, b) * roadFactor;
}

/**
 * The should-cost of one trip over `legs` (the road legs of a lane, or the one leg of a rate card or tender lane)
 * with `truck`, at the moment `at`. `truck` that is not a known type ('*', any truck) is estimated for the default
 * truck, and the estimate says so.
 */
export function shouldCost(legs: CostLeg[], truck: string, at: number, st: Pick<CostInputState, 'inputs' | 'tolls' | 'diesel' | 'placeDiesel'>): Estimate {
  const I = st.inputs;
  const assumptions: string[] = [];
  const missing: string[] = [];
  const t: Truck = isTruck(truck) ? truck : DEFAULT_TRUCK;
  if (!isTruck(truck)) assumptions.push(`The rate is for any truck; estimated for a ${DEFAULT_TRUCK}.`);
  const T = I.trucks[t];
  const lines: CostLine[] = [];
  if (!legs.length) missing.push('road legs: this lane has none');

  // distance
  let km: number | null = 0;
  for (const l of legs) {
    const d = legKm(l, I.roadFactor);
    if (d == null) {
      missing.push(`distance from ${placeName(l.from)} to ${placeName(l.to)}: a place has no position on record`);
      km = null;
    } else if (km != null) km += d;
  }
  if (km != null && legs.length) {
    const routed = legs.filter((l) => l.from !== l.to && ROAD_KM[l.from < l.to ? `${l.from}|${l.to}` : `${l.to}|${l.from}`] != null).length;
    const est = legs.length - routed;
    assumptions.push(
      `Distance ${r0(km).toLocaleString('en-IN')} km${legs.length > 1 ? ` over ${legs.length} road legs` : ''}: ${routed ? `${est ? `${routed} leg${routed === 1 ? '' : 's'} ` : ''}${ROAD_KM_SOURCE}` : ''}${routed && est ? '; ' : ''}${est ? `${routed ? `${est} leg${est === 1 ? '' : 's'} ` : ''}straight-line distance × ${I.roadFactor} (no road network for ${est === 1 && !routed ? 'it' : 'those places'})` : ''}.`,
    );
  }

  // fuel
  const start = legs[0]?.from;
  const p = start ? dieselForTrip(st, start, at, I.dieselMaxAgeDays) : null;
  if (!p) missing.push(`diesel price: none entered in the ${I.dieselMaxAgeDays} days before ${new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`);
  else assumptions.push(`Diesel ₹${p.inrPerL}/L, ${p.place ? `the price entered for ${placeName(p.place)}` : `the weekly price the fuel clauses use${start ? ` (none entered for ${placeName(start)})` : ''}`}, week of ${weekLabel(p.weekStart)}.`);
  if (p && km != null) lines.push({ key: 'fuel', label: LINE_LABEL.fuel, inr: (km / T.kmPerL) * p.inrPerL, how: `${r0(km).toLocaleString('en-IN')} km ÷ ${T.kmPerL} km/L × ₹${p.inrPerL}/L` });

  // tolls
  const tolls: TollState[] = [];
  for (const l of legs) {
    const x = st.tolls.get(tollKey(l.from, l.to, t)) ?? st.tolls.get(tollKey(l.to, l.from, t));
    if (!x) missing.push(`tolls from ${placeName(l.from)} to ${placeName(l.to)} for a ${t}: not entered`);
    else {
      tolls.push(x);
      const fy = aprilBefore(at);
      if (x.checkedAt < fy) assumptions.push(`Tolls ${placeName(x.from)} to ${placeName(x.to)} were checked on ${dayText(x.checkedAt)}, before toll fees were revised on ${dayText(fy)}; they may be out of date.`);
      if (x.from !== l.from) assumptions.push(`Tolls from ${placeName(l.from)} to ${placeName(l.to)} are taken from the other direction.`);
    }
  }
  if (tolls.length && tolls.length === legs.length) {
    const sum = tolls.reduce((a, x) => a + x.inrPerTrip, 0);
    const plazas = tolls.every((x) => x.plazas != null) ? tolls.reduce((a, x) => a + (x.plazas ?? 0), 0) : null;
    lines.push({ key: 'tolls', label: LINE_LABEL.tolls, inr: sum, how: `${tolls.map((x) => `${inr(x.inrPerTrip)} ${placeName(x.from)} to ${placeName(x.to)}, checked ${dayText(x.checkedAt)}`).join('; ')}${plazas != null ? ` (${plazas} plaza${plazas === 1 ? '' : 's'})` : ''}` });
  }

  // driver and wear
  let days: number | null = null;
  if (km != null && legs.length) {
    const run = Math.max(1, Math.ceil(km / I.kmPerDay - 1e-9));
    days = run + I.handlingDays;
    lines.push({ key: 'driver', label: LINE_LABEL.driver, inr: days * (T.wagePerDay + T.allowancePerDay), how: `${days} days (${run} on the road at ${I.kmPerDay} km a day + ${I.handlingDays} to load and unload) × (${inr(T.wagePerDay)} wage + ${inr(T.allowancePerDay)} allowance)` });
    lines.push({ key: 'wear', label: LINE_LABEL.wear, inr: km * (T.maintPerKm + T.tyresPerKm), how: `${r0(km).toLocaleString('en-IN')} km × (₹${T.maintPerKm} maintenance + ₹${T.tyresPerKm} tyres a km)` });
  }

  // empty return and margin, on what is known
  const running = lines.reduce((a, l) => a + l.inr, 0);
  if (lines.length) {
    lines.push({ key: 'empty', label: LINE_LABEL.empty, inr: (running * I.emptyReturnPct) / 100, how: `${I.emptyReturnPct}% of the running cost ${inr(running)}` });
    const sub = running + (running * I.emptyReturnPct) / 100;
    lines.push({ key: 'margin', label: LINE_LABEL.margin, inr: (sub * I.marginPct) / 100, how: `${I.marginPct}% of ${inr(sub)}` });
  }
  assumptions.push(`Truck ${t}: ${T.kmPerL} km/L, driver ${inr(T.wagePerDay)} + ${inr(T.allowancePerDay)} a day, maintenance ₹${T.maintPerKm} and tyres ₹${T.tyresPerKm} a km.`);
  assumptions.push('Vehicle finance, insurance, permits and loading charges are not in the estimate.');
  for (const l of lines) l.inr = r0(l.inr);
  const partial = lines.reduce((a, l) => a + l.inr, 0);
  const total = missing.length ? null : partial;
  const top = [...lines].sort((a, b) => b.inr - a.inr)[0];
  return { truck: t, km: km == null ? null : r0(km), days, lines, assumptions, missing, total, partial, driver: total && top ? { label: top.label, share: top.inr / total } : null };
}

/** The 1 April 00:00 India time on or before `t`: toll fees on national highways are revised each year then. */
export function aprilBefore(t: number): number {
  const ist = new Date(t + 5.5 * 36e5);
  const y = ist.getUTCMonth() >= 3 ? ist.getUTCFullYear() : ist.getUTCFullYear() - 1;
  return Date.UTC(y, 3, 1) - 5.5 * 36e5;
}
const dayText = (t: number) => new Date(t + 5.5 * 36e5).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export interface Gap {
  /** the rate's difference from the estimate, as a share of the estimate (0.12 = 12% above) */
  pct: number;
  text: string;
}
/** The contracted (or bid) rate against the estimate, with the largest part of the estimate. Null without a total. */
export function gapToRate(e: Estimate, rateInr: number, what = 'The contracted rate'): Gap | null {
  if (e.total == null || !(e.total > 0) || !(rateInr > 0)) return null;
  const pct = rateInr / e.total - 1;
  const rel = Math.abs(pct) < 0.005 ? 'in line with' : `${Math.round(Math.abs(pct) * 100)}% ${pct > 0 ? 'above' : 'below'}`;
  return { pct, text: `${what} is ${rel} the estimate${e.driver ? `; ${e.driver.label.toLowerCase()} is ${Math.round(e.driver.share * 100)}% of the estimate` : ''}.` };
}

// ---------- tolls from a sheet ----------
const TRUCK_WORDS: [RegExp, Truck][] = [
  [/407|2\.5\s*t/i, 'Tata 407 (2.5 t)'],
  [/\b20\s*(ft|feet)?\b|sxl|7\s*t/i, '20 ft SXL (7 t)'],
  [/\b32\s*(ft|feet)?\b|mxl|15\s*t/i, '32 ft MXL (15 t)'],
];
export function truckFromText(s: string): Truck | undefined {
  const v = s.trim();
  if (isTruck(v)) return v;
  return TRUCK_WORDS.find(([re]) => re.test(v))?.[1];
}
/** Rows of tolls per lane and truck. A second row for the same lane and truck is an error. */
export function readTolls(rows: string[][], m: SheetMapping): { tolls: TollEntry[]; errors: RowError[]; rows: number } {
  const { records } = toRecords(rows);
  const miss = missingFields(m, 'tolls');
  if (miss.length) return { tolls: [], errors: [{ row: 1, msg: `Missing columns: ${miss.join(', ')}` }], rows: records.length };
  const out = new Map<string, TollEntry>();
  const errors: RowError[] = [];
  for (const { row, r } of records) {
    const g = (k: string) => (m[k] ? (r[m[k]] ?? '') : '');
    const from = resolveLocation(g('from'));
    const to = resolveLocation(g('to'));
    const truck = truckFromText(g('truck'));
    const toll = Number(g('toll').replace(/[,\s₹]/g, '').replace(/(inr|rs\.?)$/i, ''));
    const pl = g('plazas').trim();
    const plazas = pl ? Number(pl) : undefined;
    const checkedAt = sheetDate(g('checked'), 'Asia/Kolkata');
    const err: string[] = [];
    if (!from) err.push(`unknown place "${g('from')}"`);
    if (!to) err.push(`unknown place "${g('to')}"`);
    if (!truck) err.push(`unknown truck "${g('truck')}"; use Tata 407, 20 ft SXL or 32 ft MXL`);
    if (!(toll >= 0 && toll <= 1e6) || g('toll').trim() === '') err.push(`toll "${g('toll')}" is not ₹ a trip`);
    if (plazas != null && !(Number.isInteger(plazas) && plazas >= 0 && plazas <= 200)) err.push(`plazas "${pl}" is not a whole number`);
    if (checkedAt == null) err.push(`unreadable date "${g('checked')}"`);
    if (err.length || !from || !to || !truck || checkedAt == null) {
      errors.push(...err.map((msg) => ({ row, msg })));
      continue;
    }
    const t: TollEntry = { from, to, truck, inrPerTrip: toll, checkedAt, ...(plazas != null ? { plazas } : {}) };
    const bad = tollErrors(t);
    if (bad.length) {
      errors.push(...bad.map((msg) => ({ row, msg })));
      continue;
    }
    const k = tollKey(from, to, truck);
    if (out.has(k)) {
      errors.push({ row, msg: `a second toll for ${placeName(from)} to ${placeName(to)}, ${truck}` });
      continue;
    }
    out.set(k, t);
  }
  return { tolls: [...out.values()], errors, rows: records.length };
}

/** Sample tolls for the sandbox (the screen gates the button on canSimulate): made-up fees, about ₹2.6 a km for a 32 ft truck. */
export function sampleTollRows(legs: CostLeg[], now: number, seed = 1): string[][] {
  const rows: string[][] = [['From', 'To', 'Truck', 'Toll ₹ a trip', 'Plazas', 'Checked on']];
  const per: Record<Truck, number> = { 'Tata 407 (2.5 t)': 1.1, '20 ft SXL (7 t)': 1.7, '32 ft MXL (15 t)': 2.6 };
  const seen = new Set<string>();
  for (const l of legs) {
    const d = legKm(l, DEFAULT_INPUTS.roadFactor);
    if (d == null || seen.has(`${l.from}|${l.to}`)) continue;
    seen.add(`${l.from}|${l.to}`);
    const plazas = Math.max(1, Math.round(d / 70));
    const day = new Date(now - ((seed % 20) + 3) * D + 5.5 * 36e5).toISOString().slice(0, 10).split('-').reverse().join('-');
    for (const t of TRUCKS) rows.push([l.from, l.to, t, String(Math.round((d * per[t] * (0.9 + ((seed + plazas) % 7) / 30)) / 10) * 10), String(plazas), day]);
  }
  return rows;
}
