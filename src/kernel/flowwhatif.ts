// What-ifs and worst cases on the automated warehouse (#280). A what-if changes the layout or the demand, or
// takes a machine out for part of the hour; it runs against the same seeds as the baseline with separate random
// streams, so each seed's difference is the effect of the change and not of different draws. Each figure is shown
// as baseline, what-if and the change, each with its range over the seeds. A change is called clear only when
// every seed moves the same way.
// The worst-case search tries taking each machine out in turn and ranks the outages by the order lines left
// waiting. Everything here is simulated; nothing is a measurement of a real site.
import { Simulation, buildScenario, utilisationReport, type ScenarioSpec } from 'openflow3d';
import { goodsToPersonSpec, partName, type AutoOptions, type Figure } from './flowsim';

export interface Outage {
  /** "pick2", "aisle/lift/0", "aisle/shuttle/3" */
  target: string;
  /** seconds into the hour it fails, and for how long */
  at: number;
  duration: number;
}
export interface AutoWhatIf {
  /** order rate multiplied by this (a peak day); 1 = as now */
  peak?: number;
  /** pick stations added (negative removes) */
  stations?: number;
  /** storage levels added, each with its own shuttle */
  levels?: number;
  outages?: Outage[];
}
export const WHATIF_RUNS = 5;
export const WHATIF_SECONDS = 3600;

/** The layout and outages a what-if gives. Stations stay 1–12, levels 2–12; outages on parts that no longer exist are dropped. */
export function applyAutoWhatIf(o: AutoOptions, w: AutoWhatIf): { options: AutoOptions; outages: Outage[] } {
  const stations = Math.max(1, Math.min(12, o.stations + (w.stations ?? 0)));
  const levels = Math.max(2, Math.min(12, o.levels + (w.levels ?? 0)));
  const options: AutoOptions = { ...o, stations, levels, ordersPerHour: Math.max(1, Math.round(o.ordersPerHour * (w.peak ?? 1))) };
  const exists = (t: string) => {
    const p = /^pick(\d+)$/.exec(t);
    if (p) return Number(p[1]) <= stations;
    const s = /^aisle\/shuttle\/(\d+)$/.exec(t);
    if (s) return Number(s[1]) < levels;
    return t === 'aisle/lift/0' || t === 'aisle/lift/1';
  };
  return { options, outages: (w.outages ?? []).filter((x) => exists(x.target) && x.duration > 0) };
}
export function whatIfSpec(o: AutoOptions, w: AutoWhatIf): ScenarioSpec {
  const { options, outages } = applyAutoWhatIf(o, w);
  const spec = goodsToPersonSpec(options);
  return { ...spec, streams: 'separate', failures: outages.map((x) => ({ target: x.target, at: x.at, duration: x.duration })) } as ScenarioSpec;
}
/** A what-if in plain words. */
export function describeWhatIf(w: AutoWhatIf): string {
  const parts: string[] = [];
  if (w.peak && w.peak !== 1) parts.push(`orders ×${w.peak}`);
  if (w.stations) parts.push(`${w.stations > 0 ? '+' : ''}${w.stations} pick station${Math.abs(w.stations) === 1 ? '' : 's'}`);
  if (w.levels) parts.push(`${w.levels > 0 ? '+' : ''}${w.levels} storage level${Math.abs(w.levels) === 1 ? '' : 's'}`);
  for (const x of w.outages ?? []) parts.push(`${partName(x.target)} out for ${Math.round(x.duration / 60)} min from minute ${Math.round(x.at / 60)}`);
  return parts.join(', ') || 'no change';
}

/** The figures a what-if is judged on, from one run. Higher is better only for lines picked. */
export const WHATIF_FIGURES = ['Lines picked per hour', 'Order cycle time', 'Order lines waiting for a station', 'Orders still open', 'Busiest machine'] as const;
export type WhatIfFigure = (typeof WHATIF_FIGURES)[number];
export const BETTER_UP: Record<WhatIfFigure, boolean> = { 'Lines picked per hour': true, 'Order cycle time': false, 'Order lines waiting for a station': false, 'Orders still open': false, 'Busiest machine': false };
export const UNIT: Record<WhatIfFigure, string> = { 'Lines picked per hour': 'lines', 'Order cycle time': 's', 'Order lines waiting for a station': 'lines', 'Orders still open': 'orders', 'Busiest machine': '%' };

function runOne(spec: ScenarioSpec, seed: number, seconds: number): Record<WhatIfFigure, number> {
  const sim = new Simulation({ seed });
  buildScenario(sim, { ...spec, seed });
  sim.run(seconds);
  const c = sim.metrics.snapshot() as Record<string, number>;
  const cycle = sim.metrics.stat('orders.cycleTime');
  return {
    'Lines picked per hour': ((c['release.lines'] ?? 0) * 3600) / seconds,
    'Order cycle time': cycle.count ? cycle.mean : 0,
    'Order lines waiting for a station': (c['orders.lines'] ?? 0) - (c['release.lines'] ?? 0),
    'Orders still open': (c['orders.created'] ?? 0) - (c['orders.completed'] ?? 0),
    'Busiest machine': (utilisationReport(sim)[0]?.busy ?? 0) * 100,
  };
}
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const spread = (name: string, xs: number[]): Figure => ({ name, mid: median(xs), lo: Math.min(...xs), hi: Math.max(...xs) });

export interface WhatIfRow {
  name: WhatIfFigure;
  base: Figure;
  alt: Figure;
  /** what-if minus baseline, seed by seed */
  change: Figure;
  /** every seed moved the same way, and not by nothing */
  clear: boolean;
  better: boolean | null; // null when not clear, or when the figure follows a change in demand
  /** lines picked when the order rate changed: it follows the orders */
  follows: boolean;
}
export interface WhatIfResult {
  what: string;
  runs: number;
  seed: number;
  rows: WhatIfRow[];
}
function compareRuns(base: Record<WhatIfFigure, number>[], alt: Record<WhatIfFigure, number>[], demandChanged = false): WhatIfRow[] {
  return WHATIF_FIGURES.map((name) => {
    const b = base.map((r) => r[name]);
    const a = alt.map((r) => r[name]);
    const d = a.map((x, i) => x - b[i]);
    const eps = 0.5; // half a line, half a second or half a percentage point
    const clear = d.every((x) => x > eps) || d.every((x) => x < -eps);
    const up = median(d) > 0;
    // with more or fewer orders, lines picked follows the demand: more is not a better layout
    const follows = demandChanged && name === 'Lines picked per hour';
    return { name, base: spread(name, b), alt: spread(name, a), change: spread(name, d), clear, better: clear && !follows ? up === BETTER_UP[name] : null, follows };
  });
}
/** The baseline and the what-if on the same seeds (seed, seed+1, …). */
export function compareAutomated(o: AutoOptions, w: AutoWhatIf, runs = WHATIF_RUNS, seconds = WHATIF_SECONDS): WhatIfResult {
  const bs = whatIfSpec(o, {});
  const as = whatIfSpec(o, w);
  const base: Record<WhatIfFigure, number>[] = [];
  const alt: Record<WhatIfFigure, number>[] = [];
  for (let r = 0; r < runs; r++) {
    base.push(runOne(bs, o.seed + r, seconds));
    alt.push(runOne(as, o.seed + r, seconds));
  }
  return { what: describeWhatIf(w), runs, seed: o.seed, rows: compareRuns(base, alt, (w.peak ?? 1) !== 1) };
}

/** Every machine that could be taken out: each pick station, both lifts, each shuttle level. */
export function machines(o: AutoOptions): string[] {
  return [...Array.from({ length: o.stations }, (_, i) => `pick${i + 1}`), 'aisle/lift/0', 'aisle/lift/1', ...Array.from({ length: o.levels }, (_, i) => `aisle/shuttle/${i}`)];
}
export interface WorstOutage {
  outage: Outage;
  name: string;
  /** extra order lines left waiting at the end, seed by seed */
  waiting: Figure;
  /** lines picked per hour lost, seed by seed */
  linesLost: Figure;
  clear: boolean;
}
export interface WorstSearch {
  tried: number;
  of: number;
  found: WorstOutage[];
  done: boolean;
}
/**
 * Takes each machine out in turn (from `at` for `duration` seconds) on the same seeds as the baseline, and ranks the
 * outages by the order lines left waiting, then by lines lost. A generator: it yields after each machine so a screen
 * stays responsive; the last value has done = true.
 */
/** The baseline runs an outage search compares against (one per seed). */
export function outageBase(o: AutoOptions, w: AutoWhatIf = {}, runs = 3, seconds = WHATIF_SECONDS): Record<WhatIfFigure, number>[] {
  const bs = whatIfSpec(o, w);
  return Array.from({ length: runs }, (_, r) => runOne(bs, o.seed + r, seconds));
}
/** One machine out, on the same seeds as `base`: lines left waiting and lines lost, seed by seed. */
export function outageOne(o: AutoOptions, w: AutoWhatIf, outage: Outage, base: Record<WhatIfFigure, number>[], seconds = WHATIF_SECONDS): WorstOutage {
  const spec = whatIfSpec(o, { ...w, outages: [...(w.outages ?? []), outage] });
  const alt = base.map((_, r) => runOne(spec, o.seed + r, seconds));
  const waiting = alt.map((x, r) => x['Order lines waiting for a station'] - base[r]['Order lines waiting for a station']);
  const lost = alt.map((x, r) => base[r]['Lines picked per hour'] - x['Lines picked per hour']);
  return { outage, name: partName(outage.target), waiting: spread('Lines left waiting', waiting), linesLost: spread('Lines lost per hour', lost), clear: waiting.every((x) => x > 0.5) || lost.every((x) => x > 0.5) };
}
/** The worst outages first: by lines left waiting, then lines lost; the top five. */
export function rankOutages(found: WorstOutage[]): WorstOutage[] {
  return [...found].sort((a, b) => b.waiting.mid - a.waiting.mid || b.linesLost.mid - a.linesLost.mid || a.outage.target.localeCompare(b.outage.target)).slice(0, 5);
}
/**
 * Takes each machine out in turn (from `at` for `duration` seconds) on the same seeds as the baseline, and ranks the
 * outages by the order lines left waiting, then by lines lost. A generator: it yields after each machine; the last
 * value has done = true. The screen runs the same steps in background workers, several machines at once.
 */
export function* searchOutages(o: AutoOptions, w: AutoWhatIf = {}, at = 600, duration = 1800, runs = 3, seconds = WHATIF_SECONDS): Generator<WorstSearch, WorstSearch> {
  const base = outageBase(o, w, runs, seconds);
  const all = machines(applyAutoWhatIf(o, w).options);
  const found: WorstOutage[] = [];
  for (let i = 0; i < all.length; i++) {
    found.push(outageOne(o, w, { target: all[i], at, duration }, base, seconds));
    if (i < all.length - 1) yield { tried: i + 1, of: all.length, found: rankOutages(found), done: false };
  }
  return { tried: all.length, of: all.length, found: rankOutages(found), done: true };
}
/** Runs the search to the end (tests and headless use). */
export function worstOutages(o: AutoOptions, w: AutoWhatIf = {}, at = 600, duration = 1800, runs = 3, seconds = WHATIF_SECONDS): WorstSearch {
  const g = searchOutages(o, w, at, duration, runs, seconds);
  for (;;) {
    const n = g.next();
    if (n.done) return n.value;
  }
}
