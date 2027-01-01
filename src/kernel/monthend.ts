// Month-end forecast: where the month is landing for on-time rate, deliveries, exceptions and freight cost.
//
// What has happened is measured from the projections; what is still to happen comes from the twin's delay
// forecast for each shipment in flight (its 21 quantiles). The on-time rate and the delivery count are
// simulated together: each run draws one delay per open shipment, keeps those that land before the month
// ends, and adds them to the deliveries already made. Draws are independent between shipments, so the range
// is narrower than reality when one disruption hits many shipments; the board says so. Exceptions still to
// come assume the last 28 days' daily rate continues. Cost is never summed across measured and estimated
// (rule 10): the cost of deliveries so far and the estimated cost of those still due are shown apart.
import type { ExceptionState, ShipmentState } from './types';
import { shipSla } from './sla';
import { type Filter } from './analytics';
import { wilson } from './stats';
import { rng } from './ids';
import type { FamilyId } from './eventfamily';

const H = 3600_000;
const D = 24 * H;

export interface Band {
  p10: number;
  p50: number;
  p90: number;
}
export interface MonthEnd {
  month: string; // YYYY-MM, UTC
  from: number;
  to: number;
  madeAt: number;
  // measured so far this month
  delivered: number;
  onTimeSoFar: number;
  onTimeSoFarRange: [number, number];
  excSoFar: number;
  costSoFarInr: number | null; // contract cost of deliveries so far; null when none is priced
  // forecast
  open: number; // shipments in scope not yet delivered
  forecastable: number; // of those, with a twin forecast
  deliveredBand: Band; // total deliveries this month
  onTimeBand: Band; // on-time rate over all this month's deliveries
  excBand: Band; // exceptions opened this month, in total
  costDueInr: Band | null; // estimated contract cost of the shipments forecast to deliver in the rest of the month
  daily: { day: number; actual?: number; band?: Band }[]; // cumulative deliveries by day
  runs: number;
}

export const monthOf = (t: number) => {
  const d = new Date(t);
  const from = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  const to = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  return { month: new Date(from).toISOString().slice(0, 7), from, to };
};
const grace = (s: ShipmentState) => shipSla(s).etaDriftH;
const inScope = (s: ShipmentState, f: Pick<Filter, 'client' | 'mode'>) => (!f.client || s.plan.clientId === f.client) && (!f.mode || s.modes.includes(f.mode));
/** A delay in hours at quantile u from a 21-point grid (0, 5%, …, 100%), linear between points. */
export function delayAtU(grid: number[], u: number): number {
  const x = Math.min(0.999999, Math.max(0, u)) * (grid.length - 1);
  const i = Math.floor(x);
  return grid[i] + (grid[i + 1] - grid[i]) * (x - i);
}
const q = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))];
};
const band = (xs: number[]): Band => ({ p10: q(xs, 0.1), p50: q(xs, 0.5), p90: q(xs, 0.9) });
/** Poisson quantiles by inversion, for the exceptions still to come. */
function poissonBand(lambda: number): Band {
  const at = (p: number) => {
    let k = 0,
      term = Math.exp(-lambda),
      cum = term;
    while (cum < p && k < 10_000) {
      k++;
      term *= lambda / k;
      cum += term;
    }
    return k;
  };
  return { p10: at(0.1), p50: at(0.5), p90: at(0.9) };
}

export interface MonthEndInput {
  ships: Iterable<ShipmentState>;
  exceptions: ExceptionState[];
  grids: Map<string, number[]>; // twin delay quantiles (hours against plan) per open shipment
  costOf: (s: ShipmentState) => number | null; // contract cost of a shipment, INR
  onTimeOf: (s: ShipmentState) => boolean; // the catalogue's on-time test for a delivered shipment
  f: Pick<Filter, 'client' | 'mode'>;
  now: number;
  runs?: number;
  seed?: number;
}
export function monthEnd(inp: MonthEndInput): MonthEnd {
  const { month, from, to } = monthOf(inp.now);
  const runs = inp.runs ?? 1000;
  const r = rng(inp.seed ?? 7);
  const all = [...inp.ships].filter((s) => inScope(s, inp.f));
  const done = all.filter((s) => s.actualDelivery != null && s.actualDelivery >= from && s.actualDelivery < to && s.actualDelivery <= inp.now);
  const open = all.filter((s) => s.actualDelivery == null);
  const k0 = done.filter(inp.onTimeOf).length;
  const priced = done.map(inp.costOf).filter((x): x is number => x != null);
  const ids = new Set(all.map((s) => s.id));
  const exc = inp.exceptions.filter((x) => ids.has(x.shipmentId));
  const excSoFar = exc.filter((x) => x.openedAt >= from && x.openedAt <= inp.now).length;
  const recent = exc.filter((x) => x.openedAt > inp.now - 28 * D && x.openedAt <= inp.now).length;
  const left = Math.max(0, (to - inp.now) / D);
  const futureExc = poissonBand((recent / 28) * left);

  const fc = open.filter((s) => inp.grids.has(s.id));
  const days = Math.round((to - from) / D);
  const today = Math.min(days, Math.floor((inp.now - from) / D) + 1);
  const cumActual = Array.from({ length: days }, (_, d) => done.filter((s) => s.actualDelivery! < from + (d + 1) * D).length);
  const nRuns: number[] = [];
  const rates: number[] = [];
  const costs: number[] = [];
  const perDay: number[][] = Array.from({ length: days }, () => []);
  for (let i = 0; i < runs; i++) {
    let n = 0,
      k = 0,
      c = 0;
    const add = new Array<number>(days).fill(0);
    for (const s of fc) {
      const dH = delayAtU(inp.grids.get(s.id)!, r());
      const at = Math.max(inp.now, s.plannedEta + dH * H);
      if (at >= to) continue;
      n++;
      if (dH <= grace(s)) k++;
      c += inp.costOf(s) ?? 0;
      add[Math.floor((at - from) / D)]++;
    }
    nRuns.push(done.length + n);
    rates.push(done.length + n ? (k0 + k) / (done.length + n) : NaN);
    costs.push(c);
    let cum = cumActual[today - 1] ?? 0; // everything delivered so far
    for (let d = Math.max(0, today - 1); d < days; d++) {
      cum += add[d];
      perDay[d].push(cum);
    }
  }
  const validRates = rates.filter((x) => !Number.isNaN(x));
  const daily = Array.from({ length: days }, (_, d) => ({ day: from + d * D, actual: d < today ? cumActual[d] : undefined, band: d >= today - 1 && perDay[d].length ? band(perDay[d]) : undefined }));
  return {
    month,
    from,
    to,
    madeAt: inp.now,
    delivered: done.length,
    onTimeSoFar: done.length ? k0 / done.length : NaN,
    onTimeSoFarRange: wilson(k0, done.length),
    excSoFar,
    costSoFarInr: priced.length ? priced.reduce((a, b) => a + b, 0) : null,
    open: open.length,
    forecastable: fc.length,
    deliveredBand: band(nRuns),
    onTimeBand: validRates.length ? band(validRates) : { p10: NaN, p50: NaN, p90: NaN },
    excBand: { p10: excSoFar + futureExc.p10, p50: excSoFar + futureExc.p50, p90: excSoFar + futureExc.p90 },
    costDueInr: fc.some((s) => inp.costOf(s) != null) ? band(costs) : null,
    daily,
    runs,
  };
}

// ---------- kept forecasts ----------
export type ForecastEvent = { type: 'MONTH_FORECAST_KEPT'; month: string; scope: { client?: string; mode?: string }; madeAt: number; onTime: Band; delivered: Band; exceptions: Band };

/** Security-pack family of each ForecastEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const FORECAST_EVENT_FAMILY: Record<ForecastEvent['type'], FamilyId> = {
  MONTH_FORECAST_KEPT: 'automation',
};

export interface KeptForecast {
  month: string;
  scope: { client?: string; mode?: string };
  madeAt: number;
  by: string;
  onTime: Band;
  delivered: Band;
  exceptions: Band;
}
export function projectForecasts(events: { type: string; actor: string }[]): KeptForecast[] {
  const out: KeptForecast[] = [];
  for (const e0 of events) {
    const e = e0 as typeof e0 & Partial<ForecastEvent>;
    if (e.type === 'MONTH_FORECAST_KEPT' && e.month && e.onTime && e.delivered && e.exceptions) out.push({ month: e.month, scope: e.scope ?? {}, madeAt: e.madeAt ?? 0, by: e.actor, onTime: e.onTime, delivered: e.delivered, exceptions: e.exceptions });
  }
  return out.sort((a, b) => b.madeAt - a.madeAt);
}
export const sameScope = (a: { client?: string; mode?: string }, b: { client?: string; mode?: string }) => (a.client ?? '') === (b.client ?? '') && (a.mode ?? '') === (b.mode ?? '');
/** For a finished month: did the actual figure land inside the kept 10–90% range? */
export function score(k: KeptForecast, actual: { onTime: number; delivered: number; exceptions: number }) {
  const inside = (b: Band, v: number) => v >= b.p10 && v <= b.p90;
  return { onTime: inside(k.onTime, actual.onTime), delivered: inside(k.delivered, actual.delivered), exceptions: inside(k.exceptions, actual.exceptions) };
}

/** Queues for the kept-forecast list (#1972): scored forecasts that missed a range, scored forecasts inside
 *  every range, forecasts whose month is not over yet, or all of them. `inside` is how many of the three
 *  ranges the actual landed in, as each row states it; null while the month is not over. */
export type KeptForecastQueue = 'missed' | 'inside' | 'waiting' | 'all';
export function filterKeptForecasts<T extends { month: string; inside: number | null }>(rows: T[], queue: KeptForecastQueue, currentMonth: string): T[] {
  return rows.filter((r) => {
    const scored = r.month < currentMonth && r.inside != null;
    switch (queue) {
      case 'missed':
        return scored && r.inside! < 3;
      case 'inside':
        return scored && r.inside === 3;
      case 'waiting':
        return r.month >= currentMonth;
      case 'all':
        return true;
    }
  });
}
