// Network design (#181): search for the layout of gateways and DCs, and the route each flow takes, with the
// lowest yearly cost within service and carbon limits. What-if network changes (#102) test one change at a
// time; this searches all of them together.
//
// The problem
//   facilities  candidate gateways and DCs in India (sea ports, airports, DCs). Keeping one open costs a fixed
//               amount a year (sample figures, FIXED_INR: a port's broker retainer and team, a DC's lease and
//               staff), stated as such
//   flows       each origin and destination pair shipped in the window, with its shipments a year (the window's
//               count scaled to a year, with the 10th to 90th percentile of its weeks as the range). An estimate
//   routes      for each flow, the routes through the candidates: the Indian gateway of each mode (sea or air)
//               for an international flow, the DC that receives an import, the DC that holds stock for a
//               stocking flow. Today's route is always one of them
//   per route   cost a shipment (each leg priced at the cheapest carrier in the sample rate catalogue,
//               kernel/orders.ts quote, an estimate), CO2e a shipment (kernel/carbon.ts, an estimate) and transit
//               days with the 10th, 50th and 90th percentile
//
// Transit times come from the same evidence the twin learns from: the delivered legs in the log. A leg with
// delivered history uses its own percentiles; a leg with none (a gateway the flow has never used) is planned
// from distance at the pace its mode shows in history (median days per km) or, with no history for the mode,
// at road 420 km a day, sea 650 km a day plus 3 days in port, air 1.5 days plus 800 km an hour; it is given the
// spread its mode shows in history. A route adds its legs' percentiles and half a day for each
// handover; adding 90th percentiles overstates the route's, so the range is wide on purpose.
//
// On time for a flow is the chance its route's transit is within the flow's target: today's route's 90th
// percentile, so today's route is on time 90% of the time by definition. The chance is read off a straight-line
// curve through the 10th, 50th and 90th percentiles.
//
// Limits: every flow must be on time at least `minOnTime` of the time, and the yearly CO2e must stay within
// today's times (1 + `co2Allowance`). Yearly cost = the fixed cost of the open facilities + each flow's
// shipments a year times its route's cost a shipment. Both parts are estimates, so they may be added. Cost is
// internal: it never goes to a client.
//
// The search
//   For a set of open facilities, each flow takes its cheapest route that uses only open facilities and meets
//   the service limit. If that breaks the carbon limit, the cheapest assignment within it is found exactly when
//   there are few combinations, else by a price on carbon (raised until the limit holds) and then a greedy pass
//   that moves flows back to cheaper routes while the limit still holds.
//   The open set is searched by local search: from today's layout, from everything open, and from each single
//   facility closed, it takes the best of opening one, closing one or swapping one for another until nothing
//   improves. Every layout evaluated is kept, and the best few distinct ones are shown beside today's.
//   `bruteForce` tries every open set and every route combination and is used by the tests on small cases.
//
// Nothing here writes to the log or changes the live network. A person compares and decides.
import type { Mode, ShipmentState } from './types';
import { LOC } from './ref';
import { buildEquipment, quote, type Equipment } from './orders';
import { distanceKm, eligibleParties } from './sim';
import { quoteCo2 } from './carbon';

const D = 864e5;

// ---------- the problem, as the solver sees it ----------
export interface DFacility {
  id: string;
  name: string;
  kind: 'port' | 'airport' | 'dc';
  fixedInr: number; // a year
}
export interface DLeg {
  mode: Mode;
  from: string;
  to: string;
  partyId: string;
  costInr: number;
  co2Kg: number;
  p10: number; // days
  p50: number;
  p90: number;
  basis: 'history' | 'planned';
  n: number; // delivered legs behind it
}
export interface DRoute {
  id: string;
  label: string;
  uses: string[]; // facility ids
  legs: DLeg[];
  costInr: number; // a shipment
  co2Kg: number; // a shipment
  p10: number;
  p50: number;
  p90: number;
}
export interface DFlow {
  id: string;
  label: string;
  perYear: number;
  perYearLo: number;
  perYearHi: number;
  targetDays: number;
  current: string; // route id
  routes: DRoute[];
}
export interface Limits {
  minOnTime: number; // 0..1
  co2Cap: number | null; // kg a year
}
export interface Problem {
  facilities: DFacility[];
  flows: DFlow[];
  limits: Limits;
}
export interface Layout {
  key: string; // the open set
  open: string[];
  choice: Record<string, string>; // flow id → route id
  fixedInr: number;
  transportInr: number;
  costInr: number; // fixed + transport
  costLo: number; // at the low and high end of the yearly volumes
  costHi: number;
  co2Kg: number;
  onTime: number; // shipment-weighted
  feasible: boolean;
  why?: string;
  moved: string[]; // flows not on today's route
}

/** Chance a route is within `target` days: a straight-line curve through (p10, 0.1), (p50, 0.5), (p90, 0.9), down to 0 at p10 − (p50 − p10) and up to 1 at p90 + (p90 − p50). */
export function onTimeOf(r: { p10: number; p50: number; p90: number }, target: number): number {
  const lo = r.p10 - Math.max(1e-6, r.p50 - r.p10);
  const hi = r.p90 + Math.max(1e-6, r.p90 - r.p50);
  const pts: [number, number][] = [
    [lo, 0],
    [r.p10, 0.1],
    [r.p50, 0.5],
    [r.p90, 0.9],
    [hi, 1],
  ];
  if (target <= lo) return 0;
  if (target >= hi) return 1;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    if (target <= x1) return x1 - x0 < 1e-9 ? y1 : y0 + ((target - x0) / (x1 - x0)) * (y1 - y0);
  }
  return 1;
}

const keyOf = (open: Iterable<string>) => [...open].sort().join(',');
const allowed = (p: Problem, f: DFlow, open: Set<string>) => f.routes.filter((r) => r.uses.every((u) => open.has(u)) && onTimeOf(r, f.targetDays) >= p.limits.minOnTime - 1e-9);

/** A layout's figures from its open set and route choices (shared with the exact solver, kernel/optimise.ts). */
export function summarise(p: Problem, open: Set<string>, choice: Record<string, string>, feasible: boolean, why?: string): Layout {
  const fixedInr = p.facilities.filter((f) => open.has(f.id)).reduce((a, f) => a + f.fixedInr, 0);
  let transport = 0,
    lo = 0,
    hi = 0,
    co2 = 0,
    onT = 0,
    vol = 0;
  const moved: string[] = [];
  for (const f of p.flows) {
    const r = f.routes.find((x) => x.id === choice[f.id]);
    if (!r) continue;
    transport += f.perYear * r.costInr;
    lo += f.perYearLo * r.costInr;
    hi += f.perYearHi * r.costInr;
    co2 += f.perYear * r.co2Kg;
    onT += f.perYear * onTimeOf(r, f.targetDays);
    vol += f.perYear;
    if (r.id !== f.current) moved.push(f.id);
  }
  return {
    key: keyOf(open),
    open: [...open].sort(),
    choice,
    fixedInr,
    transportInr: transport,
    costInr: fixedInr + transport,
    costLo: fixedInr + lo,
    costHi: fixedInr + hi,
    co2Kg: co2,
    onTime: vol ? onT / vol : 1,
    feasible,
    why,
    moved,
  };
}

/** The network-design flow queues (#2022): by the chosen route against today’s, and any planned leg on it. */
export type FlowQueue = 'moved' | 'same' | 'planned' | 'all';
export function filterFlows<T extends Pick<DFlow, 'current' | 'id' | 'routes'>>(rows: readonly T[], choice: Record<string, string>, queue: FlowQueue): T[] {
  if (queue === 'all') return [...rows];
  return rows.filter((f) => {
    const r = f.routes.find((x) => x.id === choice[f.id]);
    if (!r) return false;
    if (queue === 'moved') return r.id !== f.current;
    if (queue === 'same') return r.id === f.current;
    return r.legs.some((l) => l.basis === 'planned');
  });
}

const EXACT_LIMIT = 20000;

/** The cheapest routes for an open set within the limits. */
export function assign(p: Problem, open: Set<string>): Layout {
  const opts = p.flows.map((f) => allowed(p, f, open));
  const blocked = p.flows.find((_, i) => !opts[i].length);
  if (blocked) return summarise(p, open, {}, false, `No route for ${blocked.label} uses only these facilities within the service limit.`);
  const cap = p.limits.co2Cap;
  const co2Of = (pick: DRoute[]) => pick.reduce((a, r, i) => a + p.flows[i].perYear * r.co2Kg, 0);
  const costOf = (pick: DRoute[]) => pick.reduce((a, r, i) => a + p.flows[i].perYear * r.costInr, 0);
  const toChoice = (pick: DRoute[]) => Object.fromEntries(pick.map((r, i) => [p.flows[i].id, r.id]));
  const cheapest = opts.map((o) => o.reduce((a, r) => (r.costInr < a.costInr ? r : a)));
  if (cap == null || co2Of(cheapest) <= cap + 1e-6) return summarise(p, open, toChoice(cheapest), true);
  const greenest = opts.map((o) => o.reduce((a, r) => (r.co2Kg < a.co2Kg ? r : a)));
  if (co2Of(greenest) > cap + 1e-6) return summarise(p, open, toChoice(greenest), false, 'Even the lowest-carbon routes through these facilities exceed the carbon limit.');
  const combos = opts.reduce((a, o) => a * o.length, 1);
  if (combos <= EXACT_LIMIT) {
    // few enough to try every combination
    let best: DRoute[] | null = null;
    let bestCost = Infinity;
    const pick: DRoute[] = [];
    const walk = (i: number) => {
      if (i === opts.length) {
        if (co2Of(pick) <= cap + 1e-6) {
          const c = costOf(pick);
          if (c < bestCost) ((bestCost = c), (best = [...pick]));
        }
        return;
      }
      for (const r of opts[i]) {
        pick.push(r);
        walk(i + 1);
        pick.pop();
      }
    };
    walk(0);
    return summarise(p, open, toChoice(best!), true);
  }
  // a price on carbon, raised until the limit holds, then flows moved back to cheaper routes while it still holds
  const at = (lam: number) => opts.map((o) => o.reduce((a, r) => (r.costInr + lam * r.co2Kg < a.costInr + lam * a.co2Kg - 1e-9 ? r : a)));
  let lo = 0,
    hi = 1;
  while (co2Of(at(hi)) > cap + 1e-6 && hi < 1e9) hi *= 2;
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2;
    if (co2Of(at(mid)) > cap + 1e-6) lo = mid;
    else hi = mid;
  }
  const pick = at(hi);
  for (let improved = true; improved;) {
    improved = false;
    for (let i = 0; i < pick.length; i++)
      for (const r of opts[i]) {
        if (r.costInr >= pick[i].costInr) continue;
        const was = pick[i];
        pick[i] = r;
        if (co2Of(pick) <= cap + 1e-6) improved = true;
        else pick[i] = was;
      }
  }
  return summarise(p, open, toChoice(pick), true);
}

/** Today's layout: each flow on today's route, every facility a route uses open. */
export function currentLayout(p: Problem): Layout {
  const open = new Set(p.flows.flatMap((f) => f.routes.find((r) => r.id === f.current)?.uses ?? []));
  const choice = Object.fromEntries(p.flows.map((f) => [f.id, f.current]));
  const l = summarise(p, open, choice, true);
  const overCap = p.limits.co2Cap != null && l.co2Kg > p.limits.co2Cap + 1e-6;
  return {
    ...l,
    feasible: !overCap,
    why: overCap ? 'Today’s layout is over the carbon limit.' : undefined,
  };
}

export interface SearchResult {
  current: Layout;
  best: Layout[]; // the best few distinct layouts found, cheapest first
  evaluated: number;
  better: boolean; // the best found is cheaper than today's
}

/** Local search over the open set, from several starts; returns the best `keep` layouts found. */
export function search(p: Problem, keep = 3): SearchResult {
  const ids = p.facilities.map((f) => f.id);
  const seen = new Map<string, Layout>();
  const evalSet = (open: Set<string>) => {
    const k = keyOf(open);
    let l = seen.get(k);
    if (!l) {
      l = assign(p, open);
      seen.set(k, l);
    }
    return l;
  };
  const score = (l: Layout) => (l.feasible ? l.costInr : Infinity);
  const current = currentLayout(p);
  const starts: Set<string>[] = [new Set(current.open), new Set(ids), ...ids.map((x) => new Set(ids.filter((y) => y !== x)))];
  for (const s0 of starts) {
    let open = s0;
    let cur = evalSet(open);
    for (;;) {
      let bestN: { open: Set<string>; l: Layout } | null = null;
      const consider = (n: Set<string>) => {
        const l = evalSet(n);
        if (score(l) < (bestN ? score(bestN.l) : score(cur)) - 1e-6) bestN = { open: n, l };
      };
      for (const x of ids) {
        const n = new Set(open);
        if (n.has(x)) n.delete(x);
        else n.add(x);
        consider(n);
      }
      for (const out of [...open])
        for (const inn of ids)
          if (!open.has(inn)) {
            const n = new Set(open);
            n.delete(out);
            n.add(inn);
            consider(n);
          }
      if (!bestN) break;
      open = (bestN as { open: Set<string>; l: Layout }).open;
      cur = (bestN as { open: Set<string>; l: Layout }).l;
    }
  }
  // a layout's open facilities that no route uses are dropped, so two keys can describe the same layout
  const tidy = (l: Layout): Layout => {
    const used = new Set(Object.entries(l.choice).flatMap(([fid, rid]) => p.flows.find((f) => f.id === fid)?.routes.find((r) => r.id === rid)?.uses ?? []));
    return l.open.every((x) => used.has(x)) ? l : assign(p, used);
  };
  const out = new Map<string, Layout>();
  for (const l of [...seen.values()]
    .filter((x) => x.feasible)
    .map(tidy)
    .sort((a, b) => a.costInr - b.costInr)) {
    const k = `${l.key}|${JSON.stringify(l.choice)}`;
    if (!out.has(k)) out.set(k, l);
    if (out.size >= keep) break;
  }
  const best = [...out.values()];
  return {
    current,
    best,
    evaluated: seen.size,
    better: !!best[0] && (!current.feasible || best[0].costInr < current.costInr - 1),
  };
}

/** Every open set and every route combination: the exact answer, for checking the search on small cases. */
export function bruteForce(p: Problem): { costInr: number; open: string[]; choice: Record<string, string> } | null {
  const ids = p.facilities.map((f) => f.id);
  let best: {
    costInr: number;
    open: string[];
    choice: Record<string, string>;
  } | null = null;
  for (let mask = 0; mask < 1 << ids.length; mask++) {
    const open = new Set(ids.filter((_, i) => mask & (1 << i)));
    const fixed = p.facilities.filter((f) => open.has(f.id)).reduce((a, f) => a + f.fixedInr, 0);
    const opts = p.flows.map((f) => f.routes.filter((r) => r.uses.every((u) => open.has(u)) && onTimeOf(r, f.targetDays) >= p.limits.minOnTime - 1e-9));
    if (opts.some((o) => !o.length)) continue;
    const pick: DRoute[] = [];
    const walk = (i: number, cost: number, co2: number) => {
      if (p.limits.co2Cap != null && co2 > p.limits.co2Cap + 1e-6) return;
      if (i === opts.length) {
        if (!best || fixed + cost < best.costInr - 1e-6)
          best = {
            costInr: fixed + cost,
            open: [...open].sort(),
            choice: Object.fromEntries(pick.map((r, j) => [p.flows[j].id, r.id])),
          };
        return;
      }
      for (const r of opts[i]) {
        pick.push(r);
        walk(i + 1, cost + p.flows[i].perYear * r.costInr, co2 + p.flows[i].perYear * r.co2Kg);
        pick.pop();
      }
    };
    walk(0, 0, 0);
  }
  return best;
}

// ---------- building the problem from the log ----------
/** Fixed cost of keeping a facility open for a year, in rupees: sample figures, not quotes or leases on file. */
export const FIXED_INR: Record<DFacility['kind'], number> = {
  port: 4_000_000,
  airport: 3_000_000,
  dc: 24_000_000,
};
/** Assumed density where a shipment carries a weight but no volume. */
export const KG_PER_CBM = 250;
/** Half a day for each handover between legs. */
export const HANDOVER_D = 0.5;
/** Spread of a leg with no history, as a share of its median, where its mode has no history either. */
export const DEFAULT_SPREAD = { p10: 0.9, p90: 1.3 };

const q = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo);
};
const legKey = (mode: Mode, from: string, to: string) => `${mode}|${from}|${to}`;

interface LegHist {
  days: number[];
}
/** Planned days for a leg with no history, from distance: at the pace its mode shows in history (days per km,
 *  the median over legs with history) when there is one, else at the stated speeds. */
export function plannedDays(mode: Mode, from: string, to: string, dwellD = 4, pace?: number): number {
  if (mode === 'warehouse') return dwellD;
  const km = from === to ? 0 : distanceKm(from, to);
  if (pace != null && pace > 0) return Math.max(0.25, pace * km);
  if (mode === 'road') return Math.max(0.25, km / 420);
  if (mode === 'ocean') return 3 + km / 650;
  return 1.5 + km / 800 / 24;
}

type Template = { mode: Mode; from: string; to: string }[];
export interface BuildOptions {
  windowD?: number;
  minOnTime?: number;
  co2Allowance?: number | null; // share over today's yearly CO2e allowed; null or absent for no limit
  /** Density of a shipment's goods from the product master (#462, `densityOf` in product.ts); null for the assumed KG_PER_CBM. */
  densityOf?: (s: ShipmentState) => { kgPerCbm: number; basis: 'master' | 'category' } | null;
}
export interface Built {
  problem: Problem;
  notes: string[];
  windowD: number;
}

/** The flows, routes and candidates from the shipments in the window. */
export function buildProblem(ships: Iterable<ShipmentState>, now: number, o: BuildOptions = {}): Built {
  const windowD = o.windowD ?? 56;
  const since = now - windowD * D;
  const all = [...ships];
  // delivered legs teach transit times; shipments created in the window give the flows
  const hist = new Map<string, LegHist>();
  for (const s of all)
    for (const l of s.legs) {
      const first = l.milestones[0];
      const end = l.milestones[l.milestones.length - 1];
      if (!first || !end || end.act == null) continue;
      const k = legKey(l.mode, l.from, l.to);
      const h = hist.get(k) ?? { days: [] };
      h.days.push(Math.max(0, (end.act - (first.act ?? first.plannedAt)) / D));
      hist.set(k, h);
    }
  const spread = new Map<Mode, { p10: number; p90: number }>();
  for (const mode of ['road', 'ocean', 'air', 'warehouse'] as Mode[]) {
    const r10: number[] = [];
    const r90: number[] = [];
    for (const [k, h] of hist)
      if (k.startsWith(`${mode}|`) && h.days.length >= 5) {
        const m = q(h.days, 0.5);
        if (m > 0) (r10.push(q(h.days, 0.1) / m), r90.push(q(h.days, 0.9) / m));
      }
    spread.set(mode, r10.length ? { p10: q(r10, 0.5), p90: q(r90, 0.5) } : DEFAULT_SPREAD);
  }

  const pace = new Map<Mode, number>();
  for (const mode of ['road', 'ocean', 'air'] as Mode[]) {
    const r: number[] = [];
    for (const [k, h] of hist) {
      const [m, from, to] = k.split('|');
      if (m !== mode || from === to || h.days.length < 3 || !LOC[from] || !LOC[to]) continue;
      r.push(q(h.days, 0.5) / distanceKm(from, to));
    }
    if (r.length) pace.set(mode, q(r, 0.5));
  }

  // a flow is an origin, a destination and whether its route holds stock: a stocking flow and a direct flow on the
  // same pair are different flows with different alternatives
  type Group = {
    origin: string;
    destination: string;
    stock: boolean;
    ships: ShipmentState[];
    patterns: Map<string, number>;
    kg: number;
    cbm: number;
  };
  const groups = new Map<string, Group>();
  const density = { master: 0, category: 0, assumed: 0 };
  for (const s of all) {
    if (s.createdAt < since || s.createdAt > now) continue;
    const stock = s.legs.some((l) => l.mode === 'warehouse');
    const k = `${s.plan.origin}>${s.plan.destination}${stock ? '>stock' : ''}`;
    const g: Group = groups.get(k) ?? {
      origin: s.plan.origin,
      destination: s.plan.destination,
      stock,
      ships: [],
      patterns: new Map<string, number>(),
      kg: 0,
      cbm: 0,
    };
    g.ships.push(s);
    g.kg += s.plan.weightKg;
    const d = o.densityOf?.(s) ?? null;
    g.cbm += s.plan.weightKg / (d?.kgPerCbm ?? KG_PER_CBM);
    density[d ? d.basis : 'assumed']++;
    const pat = s.legs.map((l) => legKey(l.mode, l.from, l.to)).join(' ');
    g.patterns.set(pat, (g.patterns.get(pat) ?? 0) + 1);
    groups.set(k, g);
  }

  const cand = Object.values(LOC).filter((l) => l.country === 'IN' && (l.kind === 'port' || l.kind === 'airport' || l.kind === 'dc'));
  const facilities: DFacility[] = cand.map((l) => ({
    id: l.id,
    name: l.name,
    kind: l.kind as DFacility['kind'],
    fixedInr: FIXED_INR[l.kind as DFacility['kind']],
  }));
  const isFac = new Set(facilities.map((f) => f.id));
  const gateways = (mode: 'ocean' | 'air') => cand.filter((l) => l.kind === (mode === 'ocean' ? 'port' : 'airport')).map((l) => l.id);
  const dcs = cand.filter((l) => l.kind === 'dc').map((l) => l.id);
  /** The gateway of a kind nearest a place abroad (the place itself if it is one), within 1,500 km. */
  const foreignGateway = (place: string, mode: 'ocean' | 'air') => {
    const kind = mode === 'ocean' ? 'port' : 'airport';
    if (LOC[place]?.kind === kind) return place;
    const near = Object.values(LOC)
      .filter((l) => l.kind === kind && l.country !== 'IN')
      .map((l) => ({ id: l.id, km: distanceKm(place, l.id) }))
      .sort((a, b) => a.km - b.km)[0];
    return near && near.km <= 1500 ? near.id : null;
  };

  const notes: string[] = [];
  const legCache = new Map<string, DLeg>();
  const flows: DFlow[] = [];
  let routeSeq = 0;
  for (const g of groups.values()) {
    const n = g.ships.length;
    const kg = g.kg / n;
    const cbm = g.cbm / n;
    const current = [...g.patterns.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const curT: Template = current.split(' ').map((k) => {
      const [mode, from, to] = k.split('|');
      return { mode: mode as Mode, from, to };
    });
    const dwellD = (() => {
      const w = curT.find((l) => l.mode === 'warehouse');
      const h = w && hist.get(legKey('warehouse', w.from, w.to));
      return h?.days.length ? q(h.days, 0.5) : 4;
    })();
    const eqFor = (mode: Mode): Equipment => {
      const lane = mode === 'ocean' ? 'IMP_OCEAN_CN' : mode === 'air' ? 'EXP_AIR_EU' : 'DOM_FTL_N';
      return buildEquipment(lane, kg, cbm);
    };
    const priceLeg = (mode: Mode, from: string, to: string, eq: Equipment): DLeg | null => {
      const ck = `${legKey(mode, from, to)}|${eq.type}|${eq.count}|${Math.round(kg)}`;
      const hit = legCache.get(ck);
      if (hit) return hit;
      if (!LOC[from] || !LOC[to]) return null;
      const h = hist.get(legKey(mode, from, to));
      const sp = spread.get(mode) ?? DEFAULT_SPREAD;
      let p10: number, p50: number, p90: number;
      if (h && h.days.length) ((p10 = q(h.days, 0.1)), (p50 = q(h.days, 0.5)), (p90 = q(h.days, 0.9)));
      else ((p50 = plannedDays(mode, from, to, dwellD, pace.get(mode))), (p10 = p50 * sp.p10), (p90 = p50 * sp.p90));
      const parties = eligibleParties(mode, from);
      if (!parties.length) return null;
      const tpl = { mode, from, to, transitH: p50 * 24 };
      const best = parties.map((pt) => ({ pt, qq: quote(pt.id, tpl, eq, kg, cbm, '') })).sort((a, b) => a.qq.rateInr - b.qq.rateInr)[0];
      const leg: DLeg = {
        mode,
        from,
        to,
        partyId: best.pt.id,
        costInr: best.qq.rateInr,
        co2Kg: quoteCo2(best.pt.id, mode, from, to, kg, mode === 'warehouse' ? p50 : 0).kg,
        p10,
        p50,
        p90,
        basis: h && h.days.length ? 'history' : 'planned',
        n: h?.days.length ?? 0,
      };
      legCache.set(ck, leg);
      return leg;
    };
    const routes: DRoute[] = [];
    const addRoute = (t: Template, uses: string[]) => {
      const clean = t.filter((l) => l.mode === 'warehouse' || l.from !== l.to);
      const route = clean.map((l) => l.mode).includes('ocean') ? 'ocean' : clean.map((l) => l.mode).includes('air') ? 'air' : 'road';
      const eq = eqFor(route);
      const legs = clean.map((l) => priceLeg(l.mode, l.from, l.to, eq));
      if (legs.some((x) => !x) || !legs.length) return;
      const ls = legs as DLeg[];
      const key = clean.map((l) => legKey(l.mode, l.from, l.to)).join(' ');
      if (routes.some((r) => r.legs.map((x) => legKey(x.mode, x.from, x.to)).join(' ') === key)) return;
      const hand = HANDOVER_D * (ls.length - 1);
      routes.push({
        id: `r${++routeSeq}`,
        label: routeLabel(ls),
        uses: [...new Set(uses)].filter((u) => isFac.has(u)).sort(),
        legs: ls,
        costInr: ls.reduce((a, x) => a + x.costInr, 0),
        co2Kg: ls.reduce((a, x) => a + x.co2Kg, 0),
        p10: ls.reduce((a, x) => a + x.p10, 0) + hand,
        p50: ls.reduce((a, x) => a + x.p50, 0) + hand,
        p90: ls.reduce((a, x) => a + x.p90, 0) + hand,
      });
    };
    // today's route first. It uses the gateways and DCs it passes through, not the flow's own end points (a plant,
    // a consignee, or the region a DC delivers to), except the DC an import is received into and a DC holding stock
    const O0 = LOC[g.origin];
    const D0 = LOC[g.destination];
    const receivedAt = O0 && D0 && O0.country !== 'IN' && D0.country === 'IN' && D0.kind === 'dc' ? [g.destination] : [];
    addRoute(curT, [...curT.flatMap((l) => [l.from, l.to]).filter((x) => x !== g.origin && x !== g.destination), ...receivedAt, ...curT.filter((l) => l.mode === 'warehouse').map((l) => l.from)]);
    const currentId = routes[0]?.id;
    if (!currentId) continue;
    const O = LOC[g.origin];
    const Dd = LOC[g.destination];
    if (!O || !Dd) continue;
    const intl = O.country !== Dd.country;
    if (intl && (O.country === 'IN' || Dd.country === 'IN')) {
      const exportFlow = O.country === 'IN';
      const home = exportFlow ? g.origin : g.destination;
      const abroad = exportFlow ? g.destination : g.origin;
      const importToDc = !exportFlow && Dd.kind === 'dc';
      for (const mode of ['ocean', 'air'] as const) {
        const fg = foreignGateway(abroad, mode);
        if (!fg) continue;
        for (const gw of gateways(mode)) {
          const inner = importToDc ? dcs : [null];
          for (const dc of inner) {
            const t: Template = exportFlow
              ? [
                  { mode: 'road', from: home, to: gw },
                  { mode, from: gw, to: fg },
                  { mode: 'road', from: fg, to: abroad },
                ]
              : [
                  { mode: 'road', from: abroad, to: fg },
                  { mode, from: fg, to: gw },
                  ...(dc
                    ? [
                        { mode: 'road' as Mode, from: gw, to: dc },
                        { mode: 'road' as Mode, from: dc, to: home },
                      ]
                    : [{ mode: 'road' as Mode, from: gw, to: home }]),
                ];
            addRoute(t, dc ? [gw, dc] : [gw]);
          }
        }
      }
    } else if (!intl && curT.some((l) => l.mode === 'warehouse')) {
      // a stocking flow: hold the stock at any candidate DC
      for (const dc of dcs)
        addRoute(
          [
            { mode: 'road', from: g.origin, to: dc },
            { mode: 'warehouse', from: dc, to: dc },
            { mode: 'road', from: dc, to: g.destination },
          ],
          [dc],
        );
    }
    const counts = weeklyCounts(g.ships, since, windowD);
    const perYear = (n * 365) / windowD;
    const target = routes[0].p90;
    flows.push({
      id: `${g.origin}>${g.destination}${g.stock ? '>stock' : ''}`,
      label: `${LOC[g.origin]?.name ?? g.origin} → ${LOC[g.destination]?.name ?? g.destination}${g.stock ? ', stock held' : ''}`,
      perYear,
      perYearLo: q(counts, 0.1) * 52,
      perYearHi: q(counts, 0.9) * 52,
      targetDays: target,
      current: currentId,
      routes,
    });
  }
  flows.sort((a, b) => b.perYear - a.perYear);
  const cur = flows.reduce((a, f) => a + f.perYear * (f.routes.find((r) => r.id === f.current)?.co2Kg ?? 0), 0);
  const co2Cap = o.co2Allowance == null ? null : cur * (1 + o.co2Allowance);
  if (density.master + density.category + density.assumed)
    notes.push(
      density.master + density.category
        ? `Volume from weight: ${density.master} shipments by their items' own package sizes, ${density.category} by the guess for their type of goods, ${density.assumed} at an assumed ${KG_PER_CBM} kg per cbm (Master data → Items).`
        : `Volume from weight at an assumed ${KG_PER_CBM} kg per cbm: no shipment's items are in the product master (Master data → Items).`,
    );
  if ([...legCache.values()].some((l) => l.basis === 'planned')) notes.push('Some legs have no delivered history: their transit is planned from distance and given the spread their mode shows.');
  return {
    problem: {
      facilities,
      flows,
      limits: { minOnTime: o.minOnTime ?? 0.85, co2Cap },
    },
    notes,
    windowD,
  };
}

/** A route in words: the places in order, a stock leg marked. */
export function routeLabel(legs: { mode: Mode; from: string; to: string }[]): string {
  const name = (id: string) => LOC[id]?.name ?? id;
  const out: string[] = [];
  for (const l of legs) {
    if (!out.length) out.push(name(l.from));
    if (l.mode === 'warehouse') out[out.length - 1] += ' (stock held)';
    else out.push(name(l.to));
  }
  return out.join(' → ');
}

function weeklyCounts(ships: ShipmentState[], since: number, windowD: number): number[] {
  const weeks = Math.max(1, Math.floor(windowD / 7));
  const c = new Array(weeks).fill(0);
  for (const s of ships) {
    const w = Math.floor((s.createdAt - since) / (7 * D));
    if (w >= 0 && w < weeks) c[w]++;
  }
  return c;
}
