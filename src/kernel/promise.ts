// Promise dates with confidence: the twin's futures of a shipment turned into delivery dates at a stated
// likelihood ("90% likely by 14 Mar"), what an earlier date at the same likelihood would cost in levers,
// and how often such dates have held against what was later delivered.
//
// These are forecasts. The wording everywhere says "likely by", never "will arrive" or "guaranteed".
import type { ShipmentState } from './types';
import { runTwin, type CostModel, type StepModel, type TwinShip } from './twin';
import { candidatesFor, type Candidate } from './mitigate';
import type { Incident } from './radar';
import { wilson } from './metrics';

const H = 36e5,
  D = 864e5;
export const LEVELS = [0.5, 0.8, 0.9, 0.95] as const;
/** Delay at delivery (hours against plan) at likelihood p, read off the twin's 21-point grid. */
export function delayAt(grid: number[], p: number): number {
  const x = Math.max(0, Math.min(1, p)) * 20;
  const i = Math.floor(x);
  return i >= 20 ? grid[20] : grid[i] + (grid[i + 1] - grid[i]) * (x - i);
}
export interface Forecast {
  sid: string;
  plannedEta: number;
  /** delivery date that is p likely to be met */
  by: Record<(typeof LEVELS)[number], number>;
  range80: [number, number]; // 10th to 90th percentile
  chanceByPlan: number; // the chance of delivery by the planned date
  grid: number[];
}
export function forecastOf(t: Pick<TwinShip, 'sid' | 'plannedEta' | 'base'>): Forecast {
  const g = t.base.grid;
  const at = (p: number) => t.plannedEta + delayAt(g, p) * H;
  let below = 0;
  for (let i = 1; i <= 20; i++) if (g[i] <= 0) below = i / 20;
  return {
    sid: t.sid,
    plannedEta: t.plannedEta,
    by: { 0.5: at(0.5), 0.8: at(0.8), 0.9: at(0.9), 0.95: at(0.95) },
    range80: [at(0.1), at(0.9)],
    chanceByPlan: g[0] > 0 ? 0 : below,
    grid: g,
  };
}

export interface Option {
  levers: Candidate[];
  costInr: number;
  by: number; // the date at the chosen likelihood, with these levers
}
/**
 * What an earlier date at the same likelihood would cost: every combination of the levers still open on the
 * shipment (at most three), each run through the twin on the same draws, keeping only the combinations that
 * buy an earlier date than any cheaper one.
 */
export function tighter(model: StepModel, s: ShipmentState, now: number, p = 0.9, incidents: Incident[] = [], runs = 300, cost?: CostModel): Option[] {
  const cands = candidatesFor(s).slice(0, 3);
  const sets: Candidate[][] = [[]];
  for (const c of cands) for (const set of [...sets]) sets.push([...set, c]);
  const opts = sets.map((set) => {
    const mods = set.length ? new Map([[s.id, set.map((c) => ({ kind: c.kind, legSeq: c.legSeq }))]]) : undefined;
    const r = runTwin(model, [s], now, null, incidents, runs, cost, mods);
    const t = r.ships[0];
    // levers act on the second track of the twin (scen), which with no scenario is the baseline plus the levers
    return { levers: set, costInr: set.reduce((a, c) => a + c.costInr, 0), by: t ? t.plannedEta + delayAt(t.scen.grid, p) * H : NaN };
  });
  opts.sort((a, b) => a.costInr - b.costInr || a.by - b.by);
  const out: Option[] = [];
  for (const o of opts) if (Number.isFinite(o.by) && (!out.length || o.by < out[out.length - 1].by - 0.5 * H)) out.push(o);
  return out;
}

export interface Held {
  p: number;
  n: number;
  met: number;
  rate: number;
  lo: number;
  hi: number;
}
export interface PromiseCheck {
  asOfDaysAgo: number;
  n: number; // shipments forecast then whose outcome is known now
  held: Held[]; // for each likelihood: how often delivery came by that date
  range80: Held; // how often delivery landed inside the 80% range
}
/**
 * Replay the twin as it stood some days ago on the shipments then in flight, and compare the dates it would
 * have quoted with what was delivered. Only shipments planned to have delivered at least three days ago are
 * scored, so that late ones still out are counted (as late) rather than left out.
 */
export function checkPromises(then: ShipmentState[], nowById: Map<string, ShipmentState>, tThen: number, daysAgo: number, fit: (ships: ShipmentState[], t: number) => StepModel, runs = 150): PromiseCheck {
  const M = fit(then, tThen);
  const inFlight = then.filter((s) => !s.actualDelivery && s.legs[0].milestones[0].act != null);
  const res = runTwin(M, inFlight, tThen, null, [], runs);
  const tNow = tThen + daysAgo * D;
  const rows: { f: Forecast; actual: number }[] = [];
  for (const t of res.ships) {
    const out = nowById.get(t.sid);
    if (!out || out.plannedEta > tNow - 3 * D) continue;
    rows.push({ f: forecastOf(t), actual: out.actualDelivery ?? tNow });
  }
  const held = LEVELS.map((p) => {
    const met = rows.filter((r) => r.actual <= r.f.by[p]).length;
    const [lo, hi] = wilson(met, rows.length);
    return { p, n: rows.length, met, rate: rows.length ? met / rows.length : NaN, lo, hi };
  });
  const inR = rows.filter((r) => r.actual >= r.f.range80[0] && r.actual <= r.f.range80[1]).length;
  const [lo, hi] = wilson(inR, rows.length);
  return { asOfDaysAgo: daysAgo, n: rows.length, held, range80: { p: 0.8, n: rows.length, met: inR, rate: rows.length ? inR / rows.length : NaN, lo, hi } };
}
