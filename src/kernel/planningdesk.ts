// The Planning desk (#1187): watches demand, supply and stock between the monthly planning meetings and prepares the
// decision when one of them leaves its range and it matters. Pure: events, the time and nothing else in; decisions out.
// It proposes only. It writes no order, moves no stock and changes no plan.
//
//   cell          one SKU at one site, its customers added together: where a decision is made. The plan watched is the
//                 consensus demand plan (demand.ts), the newest by its as-of; by month before by week when both are
//   demand        each closed week since the plan was made, against the plan's rate a day (a month plan counts a week
//                 as 7 of the month's days). It has left its range only when all of these hold:
//                   lasting      the last two closed weeks are both at least MIN_CHANGE off, the same way. One odd week
//                                is not a change
//                   the range    the total of the last weeks (at most WINDOW_W) is outside the plan's own 80% range
//                   chance       the total is further from the plan than the item's own week-to-week scatter and the
//                                plan's own past errors (its range) explain together, at a bar set so that all items, both directions and every week of a month together
//                                raise a false alarm in about FALSE_ALARM of months. The scatter is measured on the
//                                year before the plan from second differences, so a season or trend is not read as
//                                scatter. Under MIN_HISTORY_W weeks of sales it is not judged, and the screen says so
//   supply        what has been recorded since the plan was agreed: a supplier's proposal for less than was asked, or a
//                 disruption that reaches it. The same limits as supplyplan.ts
//   stock         a count below the safety stock of the adopted inventory policy. No adopted policy, no range: not judged
//   what follows  the next HORIZON_D days, a day at a time, at the new rate of demand (low, middle, high):
//                   on hand      the last count; none counted: no buffer is assumed, and the decision says so
//                   arriving     what the plan orders, as supplyplan.ts reads it: demand less stock left, no more than
//                                the suppliers can supply. Inside the lead time it is assumed on order; for a low count
//                                only the inbound shipments on record are used there
//                   short        a sale that finds no stock is lost, not carried over
//   options       do nothing; change the plan (orders for the new rate land after the lead time); move stock from a site
//                 that can spare it, then change the plan; expedite, then change the plan. Each with the units short,
//                 the share of demand met and an estimated cost, as ranges over demand and arrival:
//                   total = extra spend + margin lost on units short + cost of holding stock, on the stock cost
//                   assumptions (transfercost.ts) and those of the supply plan (supplyplan.ts ASSUME)
//   a decision    only when a signal fired AND the cheapest option beats doing nothing by MIN_STAKE_INR. A swing the
//                 stock on hand covers raises nothing; it is listed as watched, with the reason
//   when          the cheapest option started now against the cheapest started at the next monthly meeting. When waiting
//                 costs at least MIN_STAKE_INR more it is raised early, else it is prepared for the meeting
//   no repeat     the id is made from the plan's cycle, the cell and what left its range, so the same change is one
//                 decision however often the desk looks; it is a new one only in a new cycle or for a new cause
import type { KernelEvent } from './types';
import { dateFormat } from './intl';
import type { IbpCycle, IbpScenario } from './ibpcycle';
import type { Position } from './inventory';
import type { SupplyDisruption } from './suppliers';
import { addPeriods, buildHistory, finaliseEvents, importEvents, periodDays, periodOf, periodStart, planFor, practiceMonth, practiceSales, projectDemand, runEvents, seriesKey, type DemandState, type Plan, type PlanLine } from './demand';
import { forecastAll, type Grain } from './demandfc';
import { hash } from './ids';
import { projectIbpCycles } from './ibpcycle';
import { adoptedPolicies, projectStockPolicy, zForService } from './stockpolicy';
import { LOC } from './ref';
import { ASSUME, commitKey, disruptedShare, practiceSources, projectSupplyPlan, type SupplySource } from './supplyplan';
import { costsFor, MIN_PRICED, projectTransferSetup, routeKey, type RouteCost, type StockCostAssumptions } from './transfercost';

const D = 864e5;
export const WINDOW_W = 4;
export const MIN_CHANGE = 0.15;
export const MIN_HISTORY_W = 12;
export const FALSE_ALARM = 0.05;
/** closed weeks looked at in a month, for the chance bar */
const LOOKS = 5;
export const HORIZON_D = 56;
export const MIN_STAKE_INR = 25_000;
/** Assumed where nothing is recorded, and said wherever it is used. Not measured. */
export const DESK_ASSUME = { leadD: 14, leadSpreadD: 4, moveLoD: 2, moveHiD: 6 };
const Z80 = 1.2816;

export type SignalKind = 'demand' | 'supply' | 'stock';
export type DeskOptionKind = 'nothing' | 'plan' | 'move' | 'expedite';
export interface Band3 {
  lo: number;
  mid: number;
  hi: number;
}
export interface DeskSignal {
  kind: SignalKind;
  /** why, in plain words, with its figures */
  text: string;
  /** where the figures came from */
  evidence: string;
}
export interface DeskOption {
  kind: DeskOptionKind;
  label: string;
  /** units moved or expedited; 0 otherwise */
  qty: number;
  from?: string;
  shortUnits: Band3;
  /** share of demand over the horizon met from stock, % */
  servicePct: Band3;
  /** extra money to spend: what a limit is set against */
  spendInr: Band3;
  /** spend, margin lost on units short and holding cost: what the options are compared on */
  totalInr: Band3;
  feasible: boolean;
  assumption: string;
}
export interface WeekSeen {
  week: string;
  actual: number;
  plan: number;
  lo: number;
  hi: number;
}
export interface PlanningDecision {
  id: string;
  sku: string;
  site: string;
  cycle: string;
  grain: Grain;
  /** demand against the plan: 1 is as planned */
  rate: Band3;
  signals: DeskSignal[];
  weeks: WeekSeen[];
  options: DeskOption[];
  recommended: DeskOptionKind;
  /** raised early because waiting for the meeting costs more, or prepared for it */
  timing: 'now' | 'meeting';
  meetingAt: number;
  /** no monthly cycle has a meeting date: the first of next month is assumed */
  meetingAssumed: boolean;
  waitCostInr: number;
  reason: string;
  assumptions: string[];
  horizonDays: number;
  simulated: boolean;
}
export type WatchState = 'in range' | 'left its range, no decision needed' | 'decision' | 'not judged';
export interface Watched {
  sku: string;
  site: string;
  state: WatchState;
  note: string;
  weeks: WeekSeen[];
}
/** The queues the Planning desk “What it watches” table filters by (#2116), on the same state each row states:
 * decision raised / out of range, covered / not judged / in range partition the list. Needs attention is a
 * decision raised, or out of range but covered. */
export type WatchedQueue = 'attention' | 'decision' | 'covered' | 'notjudged' | 'inrange' | 'all';
export function filterWatched<T extends { state: WatchState }>(rows: readonly T[], queue: WatchedQueue): T[] {
  if (queue === 'all') return [...rows];
  return rows.filter((r) =>
    queue === 'attention'
      ? r.state === 'decision' || r.state === 'left its range, no decision needed'
      : queue === 'decision'
        ? r.state === 'decision'
        : queue === 'covered'
          ? r.state === 'left its range, no decision needed'
          : queue === 'notjudged'
            ? r.state === 'not judged'
            : r.state === 'in range',
  );
}
export interface DeskView {
  plan: Pick<Plan, 'cycle' | 'grain' | 'asOf' | 'status' | 'simulated'> | null;
  /** closed weeks of sales since the plan was made */
  weeksSeen: number;
  decisions: PlanningDecision[];
  watched: Watched[];
}
export interface DeskInputs {
  /** counted stock and inbound (inventory.ts) */
  positions?: readonly Position[];
  /** active supplier disruptions (suppliers.ts) */
  disruptions?: SupplyDisruption[];
  /** measured routes between sites (transfercost.ts routeCosts) */
  routes?: Map<string, RouteCost>;
  clientOf?: (sku: string) => string | undefined;
}

const n0 = (v: number) => Math.round(v).toLocaleString('en-IN');
const inr = (v: number) => `₹${n0(v)}`;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const day = (t: number) => dateFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(t);
const place = (site: string) => LOC[site]?.name ?? site;
const cellKey = (sku: string, site: string) => `${sku}|${site}`;

// ---------- the demand check ----------
/** Week-to-week scatter as a share of the level, from second differences: a season or a trend cancels out. */
export function scatterShare(y: readonly number[]): number | null {
  const x = y.slice(-52);
  if (x.length < MIN_HISTORY_W) return null;
  const level = sum([...x]) / x.length;
  if (level <= 0) return null;
  let s = 0;
  for (let i = 1; i < x.length - 1; i++) s += (x[i] - (x[i - 1] + x[i + 1]) / 2) ** 2;
  return Math.sqrt(s / (x.length - 2) / 1.5) / level;
}
/** How many standard deviations count as more than chance for `cells` watched both ways: for the weekly scatter, looked at
 *  every week of a month, and for the plan's own error, which is the same all month. */
export interface ChanceBar {
  weeks: number;
  plan: number;
}
export function chanceBar(cells: number, falseAlarm = FALSE_ALARM): ChanceBar {
  const z = (looks: number) => zForService(100 * (1 - falseAlarm / (2 * looks * Math.max(1, cells))));
  return { weeks: z(LOOKS), plan: z(1) };
}
export interface DemandCheck {
  left: boolean;
  why: string;
  rate: Band3;
}
/** Whether the weeks since the plan have left its range for good. `scatter` is the item's own (`scatterShare`). */
export function checkDemand(weeks: readonly WeekSeen[], scatter: number, bar: ChanceBar): DemandCheck {
  const w = weeks.slice(-WINDOW_W);
  const asPlanned: Band3 = { lo: 1, mid: 1, hi: 1 };
  const no = (why: string): DemandCheck => ({ left: false, why, rate: asPlanned });
  if (w.length < 2) return no('Under two closed weeks since the plan was made.');
  const plan = sum(w.map((x) => x.plan));
  const act = sum(w.map((x) => x.actual));
  if (plan <= 0) return no('The plan has no demand in these weeks.');
  const off = (x: WeekSeen) => (x.plan > 0 ? x.actual / x.plan - 1 : 0);
  const [a, b] = w.slice(-2).map(off);
  const side = Math.sign(act - plan);
  if (!(a * side >= MIN_CHANGE && b * side >= MIN_CHANGE)) return no('The last two weeks are not both well off the plan.');
  if (act <= sum(w.map((x) => x.hi)) && act >= sum(w.map((x) => x.lo))) return no('The total is inside the plan’s 80% range.');
  // a count of units scatters by at least its square root
  const sd = Math.sqrt(sum(w.map((x) => Math.max((scatter * x.plan) ** 2, x.plan))));
  // the plan itself can be off, the same way every week: its range says how far, and which way when it is lopsided. That
  // error is drawn once for the month, not once a look, so its bar leaves the looks out
  const lo = sum(w.map((x) => x.lo));
  const hi = sum(w.map((x) => x.hi));
  const away = side * (act - (lo + hi) / 2);
  if (away < Math.hypot(bar.weeks * sd, (bar.plan * (hi - lo)) / 2 / Z80)) return no('The change is no larger than usual week-to-week scatter and the plan’s own past errors can explain.');
  const mid = act / plan;
  const e = (Z80 * sd * Math.max(1, Math.sqrt(mid))) / plan;
  return { left: true, why: '', rate: { lo: Math.max(0, mid - e), mid, hi: mid + e } };
}

// ---------- what follows, a day at a time ----------
interface Cell {
  sku: string;
  site: string;
  /** planned demand on day d from now */
  planned: number[];
  onHand: number;
  counted: boolean;
  target: number;
  leadD: number;
  /** what the suppliers can supply on day d; Infinity with no source */
  capNow: number[];
  capAgreed: number[];
  /** recorded inbound by day, used inside the lead time when the count is the signal */
  inbound?: number[];
  costs: StockCostAssumptions;
}
interface Act {
  /** day the plan is changed; orders for the new rate land a lead time later */
  changeD?: number;
  /** units landing on a day, over the plan */
  extra?: { d: number; qty: number };
}
interface RunResult {
  short: number[];
  demand: number;
  /** average stock held over the horizon */
  held: number;
}
function run(c: Cell, rate: number, cap: number[], act: Act, inboundOnly = !!c.inbound): RunResult {
  let have = c.onHand;
  let asPlanned = c.onHand;
  let held = 0;
  let demand = 0;
  const short: number[] = [];
  const lands = act.changeD == null ? Infinity : act.changeD + c.leadD;
  for (let d = 0; d < HORIZON_D; d++) {
    const need = c.planned[d] * rate;
    const open = d >= c.leadD;
    let r: number;
    if (d >= lands) r = Math.min(cap[d], Math.max(0, need + c.target - have));
    else if (!open && inboundOnly) r = c.inbound![d] ?? 0;
    else r = Math.min(cap[d], Math.max(0, c.planned[d] + (open ? c.target : 0) - asPlanned));
    asPlanned = Math.max(0, asPlanned + r - c.planned[d]);
    if (act.extra?.d === d) have += act.extra.qty;
    have += r;
    const sold = Math.min(need, have);
    short.push(need - sold);
    have -= sold;
    demand += need;
    held += have;
  }
  return { short, demand, held: held / HORIZON_D };
}
const band = (mid: number, all: number[]): Band3 => ({ lo: Math.min(mid, ...all), mid, hi: Math.max(mid, ...all) });
const rounded = (b: Band3): Band3 => ({ lo: Math.round(b.lo), mid: Math.round(b.mid), hi: Math.round(b.hi) });
const pct = (b: Band3): Band3 => ({ lo: Math.round(b.lo * 1000) / 10, mid: Math.round(b.mid * 1000) / 10, hi: Math.round(b.hi * 1000) / 10 });

interface Donor {
  site: string;
  spare: number;
  arriveD: [number, number, number];
  unitInr: Band3;
  basis: string;
}
const HOLD_INR = (ASSUME.unitValueInr * ASSUME.holdingPctYear * HORIZON_D) / 100 / 365;

/** Every option for a cell, started on day `start`. */
function optionsFor(c: Cell, rate: Band3, donors: Donor[], start: number): DeskOption[] {
  const rates = [rate.lo, rate.mid, rate.hi];
  const price = (kind: DeskOptionKind, label: string, assumption: string, qty: number, act: (lateness: 0 | 1 | 2) => Act, unit: Band3, extra: Partial<DeskOption> = {}): DeskOption => {
    const at = (f: number, i: 0 | 1 | 2, u: number) => {
      const r = run(c, f, c.capNow, act(i));
      const s = sum(r.short);
      return { short: s, service: r.demand > 0 ? 1 - s / r.demand : 1, total: qty * u + s * c.costs.lostMarginPerUnitInr + r.held * HOLD_INR };
    };
    const mid = at(rate.mid, 1, unit.mid);
    const all = rates.flatMap((f) => ([0, 1, 2] as const).flatMap((i) => [unit.lo, unit.hi].map((u) => at(f, i, u))));
    return {
      kind, label, qty: Math.round(qty), assumption, feasible: true,
      shortUnits: rounded(band(mid.short, all.map((x) => x.short))),
      servicePct: pct(band(mid.service, all.map((x) => x.service))),
      spendInr: rounded({ lo: qty * unit.lo, mid: qty * unit.mid, hi: qty * unit.hi }),
      totalInr: rounded(band(mid.total, all.map((x) => x.total))),
      ...extra,
    };
  };
  const free: Band3 = { lo: 0, mid: 0, hi: 0 };
  const nothing = price('nothing', 'Do nothing', 'The plan and its orders stay as they are for the whole horizon.', 0, () => ({}), free);
  const plan = price('plan', rate.mid >= 1 ? 'Change the plan and order for it' : 'Change the plan and order less', `New orders land after the lead time of ${c.leadD} days, at the usual price.`, 0, () => ({ changeD: start }), free);
  const out = [nothing, plan];
  /** units still short from day d on, once the plan is changed: what a quicker supply could cover */
  const gapFrom = (d: number) => sum(run(c, rate.mid, c.capNow, { changeD: start }).short.slice(d));
  const none = (kind: DeskOptionKind, label: string, why: string): DeskOption => ({ ...nothing, kind, label, assumption: why, feasible: false });
  const days = (xs: [number, number, number]) => xs.map((d) => Math.round(start + d)) as [number, number, number];

  let best: DeskOption | null = null;
  for (const o of donors) {
    const land = days(o.arriveD);
    const qty = Math.min(o.spare, gapFrom(land[1]));
    if (qty < 1) continue;
    const x = price('move', `Move ${n0(qty)} units from ${place(o.site)}, then change the plan`, `${o.basis}. ${place(o.site)} can spare ${n0(o.spare)} units over its own planned demand and lead time.`, qty, (i) => ({ changeD: start, extra: { d: land[i], qty } }), o.unitInr, { from: o.site });
    if (!best || x.totalInr.mid < best.totalInr.mid) best = x;
  }
  out.push(best ?? none('move', 'Move stock', donors.length ? 'Nothing would be short by the time moved stock arrived.' : 'No other site has counted stock of this item to spare.'));
  const lead: [number, number, number] = [c.costs.expediteLeadLoD, (c.costs.expediteLeadLoD + c.costs.expediteLeadHiD) / 2, c.costs.expediteLeadHiD];
  const land = days(lead);
  const qty = gapFrom(land[1]);
  const u = c.costs.expediteCostPerUnitInr;
  out.push(
    qty >= 1
      ? price('expedite', `Expedite ${n0(qty)} units, then change the plan`, `${inr(u)} a unit over ordering as usual, landing in ${lead[0]} to ${lead[2]} days (stock cost assumptions).`, qty, (i) => ({ changeD: start, extra: { d: land[i], qty } }), { lo: u, mid: u, hi: u })
      : none('expedite', 'Expedite', 'Nothing would be short by the time expedited stock arrived.'),
  );
  return out;
}
/** The cheapest option on the middle estimate; on a tie, the one that spends and changes least (the order listed). */
export function cheapest(options: readonly DeskOption[]): DeskOption {
  return options.filter((o) => o.feasible).reduce((a, b) => (b.totalInr.mid < a.totalInr.mid ? b : a));
}

// ---------- the meeting ----------
/** The next monthly meeting with a date: the executive stage of an open cycle, else the first of next month, assumed. */
export function nextMeeting(cycles: Iterable<IbpCycle>, now: number): { at: number; assumed: boolean } {
  const due = [...cycles].filter((c) => !c.decision?.signedAt).map((c) => c.stages.at(-1)?.dueAt ?? 0).filter((t) => t > now).sort((a, b) => a - b);
  if (due.length) return { at: due[0], assumed: false };
  return { at: periodStart(addPeriods(periodOf(now, 'month'), 'month', 1), 'month'), assumed: true };
}

// ---------- the desk ----------
/** The plan to watch: the newest as-of; a final one before a draft, then by month before by week. */
export function watchedPlan(st: DemandState): Plan | null {
  const ps = (['month', 'week'] as Grain[]).map((g) => planFor(st, g)).filter((p): p is Plan => !!p?.lines.length);
  return ps.sort((a, b) => periodStart(b.asOf, b.grain) - periodStart(a.asOf, a.grain) || Number(b.status === 'final') - Number(a.status === 'final'))[0] ?? null;
}
const rateAt = (byPeriod: Map<string, PlanLine[]>, grain: Grain, t: number, f: (l: PlanLine) => number) => {
  const p = periodOf(t, grain);
  return sum((byPeriod.get(p) ?? []).map(f)) / periodDays(p, grain);
};

/** What the desk sees now: the decisions to raise, and everything it watches with the reason nothing was raised. */
export function planningDesk(events: readonly KernelEvent[], now: number, x: DeskInputs = {}): DeskView {
  const demand = projectDemand(events);
  const plan = watchedPlan(demand);
  if (!plan) return { plan: null, weeksSeen: 0, decisions: [], watched: [] };
  const supply = projectSupplyPlan(events);
  const policies = adoptedPolicies(projectStockPolicy(events));
  const setup = projectTransferSetup(events);
  const meeting = nextMeeting(projectIbpCycles(events).values(), now);
  const hist = buildHistory(demand, 'week', now);
  const planFrom = periodStart(plan.asOf, plan.grain);
  const agreedAt = plan.finalisedAt ?? demand.runs.get(plan.runId)?.at ?? planFrom;
  const positions = new Map((x.positions ?? []).filter((p) => !p.noCount).map((p) => [cellKey(p.sku, p.site), p]));
  const disruptions = x.disruptions ?? [];

  const cells = new Map<string, PlanLine[]>();
  for (const l of plan.lines) cells.set(cellKey(l.sku, l.site), [...(cells.get(cellKey(l.sku, l.site)) ?? []), l]);
  const bar = chanceBar(cells.size);
  const seriesBy = new Map(hist.series.map((s) => [s.key, s]));

  // closed weeks since the plan was made: whole weeks only
  const weekStarts: string[] = [];
  if (hist.asOf) for (let w = periodOf(planFrom, 'week'); w < hist.asOf; w = addPeriods(w, 'week', 1)) if (periodStart(w, 'week') >= planFrom) weekStarts.push(w);

  const decisions: PlanningDecision[] = [];
  const watched: Watched[] = [];
  const built = [...cells.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([key, lines]) => {
    const { sku, site } = lines[0];
    const byPeriod = new Map<string, PlanLine[]>();
    for (const l of lines) byPeriod.set(l.period, [...(byPeriod.get(l.period) ?? []), l]);
    const keys = [...new Set(lines.map((l) => l.key))];
    const week = (w: string, f: (l: PlanLine) => number) => sum(Array.from({ length: 7 }, (_, i) => rateAt(byPeriod, plan.grain, periodStart(w, 'week') + i * D, f)));
    const weeks: WeekSeen[] = weekStarts
      .filter((w) => byPeriod.has(periodOf(periodStart(w, 'week'), plan.grain)))
      .map((w) => ({ week: w, actual: sum(keys.map((k) => hist.actual.get(`${k}|${w}`) ?? 0)), plan: week(w, (l) => l.final), lo: week(w, (l) => l.finalLo), hi: week(w, (l) => l.finalHi) }));
    // the cell's own history before the plan, customers together, for its scatter
    const before = new Map<string, number>();
    for (const k of keys) {
      const s = seriesBy.get(k);
      s?.periods.forEach((p, i) => p < periodOf(planFrom, 'week') && before.set(p, (before.get(p) ?? 0) + s.y[i]));
    }
    const scatter = scatterShare([...before.keys()].sort().map((p) => before.get(p)!));
    const check = scatter == null ? null : checkDemand(weeks, scatter, bar);
    return { key, sku, site, byPeriod, weeks, scatter, check };
  });

  const srcOf = (sku: string, site: string) => [...supply.sources.values()].filter((s) => s.sku === sku && s.site === site).sort((a, b) => a.leadTimeD - b.leadTimeD);
  const leadOf = (s: SupplySource[]) => Math.ceil(s.length ? Math.min(...s.map((q) => q.leadTimeD + q.leadSpreadD)) : DESK_ASSUME.leadD + DESK_ASSUME.leadSpreadD);
  // the plan's last period stands for days past its end
  const planned = (b: (typeof built)[number], f: (l: PlanLine) => number) => {
    const last = periodStart([...b.byPeriod.keys()].sort().at(-1)!, plan.grain);
    return Array.from({ length: HORIZON_D }, (_, d) => rateAt(b.byPeriod, plan.grain, Math.min(now + d * D, last), f));
  };

  for (const b of built) {
    const { sku, site, weeks } = b;
    const pos = positions.get(b.key);
    const srcs = srcOf(sku, site);
    const leadD = leadOf(srcs);
    const signals: DeskSignal[] = [];
    const costs = costsFor(setup.costs, x.clientOf?.(sku), sku).a;
    let rate: Band3 = { lo: 1, mid: 1, hi: 1 };
    if (b.check?.left) {
      rate = b.check.rate;
      const w = weeks.slice(-WINDOW_W);
      signals.push({
        kind: 'demand',
        text: `Demand for ${sku} at ${place(site)} has been ${Math.round(Math.abs(rate.mid - 1) * 100)}% ${rate.mid > 1 ? 'above' : 'below'} the plan over the last ${w.length} weeks: ${n0(sum(w.map((q) => q.actual)))} sold against ${n0(sum(w.map((q) => q.plan)))} planned (80% range ${n0(sum(w.map((q) => q.lo)))} to ${n0(sum(w.map((q) => q.hi)))}).`,
        evidence: `Sales history, weeks of ${day(periodStart(w[0].week, 'week'))} to ${day(periodStart(w.at(-1)!.week, 'week'))}, against the ${plan.status} ${plan.cycle} plan. Both of the last two weeks are at least ${Math.round(MIN_CHANGE * 100)}% off, and the total is further out than this item’s week-to-week scatter of ${Math.round(b.scatter! * 100)}% and the plan’s own past errors explain.`,
      });
    }
    // supplier limits, as they stood when the plan was agreed and as they are now
    const heard: DeskSignal[] = [];
    const caps = (sinceToo: boolean) =>
      Array.from({ length: HORIZON_D }, (_, d) => {
        if (!srcs.length) return Infinity;
        const t = now + d * D;
        const p = periodOf(t, plan.grain);
        return sum(
          srcs.map((s) => {
            let c = d < leadD ? Infinity : s.perWeek / 7;
            const ds = disruptions.filter((q) => sinceToo || q.from <= agreedAt);
            if (d >= leadD) c *= 1 - disruptedShare(s, ds, t, t + D).share;
            const reply = supply.commitments.get(commitKey(plan.cycle, plan.grain, sku, site, s.supplier, p));
            if (reply?.reply === 'proposed' && (sinceToo || reply.at <= agreedAt)) c = Math.min(c, reply.qty / periodDays(p, plan.grain));
            return c;
          }),
        );
      });
    const capAgreed = caps(false);
    const capNow = caps(true);
    if (capNow.some((c, d) => c < capAgreed[d] - 1e-9)) {
      for (const s of srcs) {
        for (const [k, r] of supply.commitments)
          if (r.reply === 'proposed' && r.at > agreedAt && r.qty < r.asked && k.startsWith(`${plan.cycle}|${plan.grain}|${sku}|${site}|${s.supplier}|`)) heard.push({ kind: 'supply', text: `${s.supplier} can supply ${n0(r.qty)} units of ${sku} for ${k.split('|').at(-1)}, not the ${n0(r.asked)} asked.`, evidence: `The supplier’s reply, by ${r.via} on ${day(r.at)}.` });
        const dis = disruptedShare(s, disruptions.filter((q) => q.from > agreedAt), now + leadD * D, now + HORIZON_D * D);
        if (dis.share > 0) heard.push({ kind: 'supply', text: `${s.supplier} is disrupted for ${Math.round(dis.share * 100)}% of the days new orders for ${sku} at ${place(site)} would land.`, evidence: 'The supplier map’s disruptions since the plan was agreed.' });
      }
    }
    signals.push(...heard);
    const policy = policies.get(cellKey(sku, site));
    const low = !!policy && !!pos && pos.onHand < policy.safetyStock;
    if (low) signals.push({ kind: 'stock', text: `${n0(pos!.onHand)} units of ${sku} are on hand at ${place(site)}, under the safety stock of ${n0(policy!.safetyStock)}.`, evidence: `The stock count${pos!.countedAt ? ` of ${day(pos!.countedAt)}` : ''} and movements since, against the adopted inventory policy.` });
    const inbound = low
      ? Array.from({ length: HORIZON_D }, (_, d) => sum(pos!.inbound.filter((q) => Math.max(0, Math.floor((q.at - now) / D)) === d).map((q) => q.qty)))
      : undefined;

    if (!signals.length) {
      watched.push({ sku, site, weeks, state: b.scatter == null ? 'not judged' : 'in range', note: b.scatter == null ? `Under ${MIN_HISTORY_W} weeks of sales before the plan: too little to know its usual scatter.` : b.check!.why });
      continue;
    }
    const cell: Cell = { sku, site, planned: planned(b, (l) => l.final), onHand: Math.max(0, pos?.onHand ?? 0), counted: !!pos, target: policy?.targetStock ?? 0, leadD, capNow, capAgreed, ...(inbound ? { inbound } : {}), costs };
    const donors: Donor[] = [];
    for (const o of built) {
      if (o.sku !== sku || o.site === site) continue;
      const op = positions.get(o.key);
      if (!op) continue;
      const oLead = leadOf(srcOf(o.sku, o.site));
      const own = sum(planned(o, (l) => l.finalHi).slice(0, oLead)) * (o.check?.left ? Math.max(1, o.check.rate.hi) : 1);
      const spare = Math.floor(op.onHand - op.reserved - own - (policies.get(o.key)?.safetyStock ?? 0));
      if (spare < 1) continue;
      const r = x.routes?.get(routeKey(o.site, site));
      const measured = r?.costInr && r.unitsPerShipment && r.priced >= MIN_PRICED;
      const a = ASSUME.transferPerUnitInr;
      donors.push({
        site: o.site,
        spare,
        arriveD: r && r.shipments >= MIN_PRICED ? r.transitD : [DESK_ASSUME.moveLoD, (DESK_ASSUME.moveLoD + DESK_ASSUME.moveHiD) / 2, DESK_ASSUME.moveHiD],
        unitInr: measured ? { lo: r.costInr![0] / r.unitsPerShipment!, mid: r.costInr![1] / r.unitsPerShipment!, hi: r.costInr![2] / r.unitsPerShipment! } : { lo: a, mid: a, hi: a },
        basis: `${measured ? `Cost a unit estimated from ${r.priced} delivered shipments on this route` : `${inr(a)} to move a unit (assumed)`}, arriving in ${r && r.shipments >= MIN_PRICED ? `${Math.round(r.transitD[0])} to ${Math.round(r.transitD[2])} days (measured)` : `${DESK_ASSUME.moveLoD} to ${DESK_ASSUME.moveHiD} days (assumed)`}`,
      });
    }
    const options = optionsFor(cell, rate, donors, 0);
    const best = cheapest(options);
    const nothing = options[0];
    const stake = nothing.totalInr.mid - best.totalInr.mid;
    if (best.kind === 'nothing' || stake < MIN_STAKE_INR) {
      const why = nothing.shortUnits.mid < 1 ? 'stock on hand and what is on order cover it' : `acting would save about ${inr(Math.max(0, stake))}, under the ${inr(MIN_STAKE_INR)} worth a person’s time`;
      watched.push({ sku, site, weeks, state: 'left its range, no decision needed', note: `${signals.map((s) => s.text).join(' ')} No decision needed: ${why}.` });
      continue;
    }
    const waitD = Math.max(0, Math.ceil((meeting.at - now) / D));
    // past the horizon the meeting comes too late to change anything in it: waiting is doing nothing
    const later = waitD >= HORIZON_D ? nothing : cheapest(optionsFor(cell, rate, donors, waitD));
    const waitCostInr = Math.max(0, later.totalInr.mid - best.totalInr.mid);
    const early = waitCostInr >= MIN_STAKE_INR;
    const kinds = [...new Set(signals.map((s) => s.kind))];
    const id = `pd-${hash([plan.cycle, plan.grain, sku, site, ...kinds, rate.mid > 1 ? 'up' : rate.mid < 1 ? 'down' : ''].join('|'))}`;
    watched.push({ sku, site, weeks, state: 'decision', note: signals.map((s) => s.text).join(' ') });
    decisions.push({
      id, sku, site, cycle: plan.cycle, grain: plan.grain, rate, signals, weeks, options, recommended: best.kind,
      timing: early ? 'now' : 'meeting', meetingAt: meeting.at, meetingAssumed: meeting.assumed, waitCostInr: Math.round(waitCostInr),
      reason: `It comes out cheapest: about ${inr(best.totalInr.mid)} against ${inr(nothing.totalInr.mid)} for doing nothing over ${HORIZON_D} days. ${early ? `Waiting for the meeting on ${day(meeting.at)} would cost about ${inr(waitCostInr)} more.` : `Waiting for the meeting on ${day(meeting.at)} costs little, so it can be decided there.`}`,
      assumptions: [
        `Every cost is an estimate over the next ${HORIZON_D} days: extra spend, ${inr(costs.lostMarginPerUnitInr)} margin lost on each unit short, and holding stock at ${ASSUME.holdingPctYear}% a year of ${inr(ASSUME.unitValueInr)} a unit.`,
        rate.mid === 1 ? 'Demand is taken as planned.' : 'Demand is assumed to stay at the new rate for the whole horizon.',
        cell.counted ? `Stock on hand: ${n0(cell.onHand)} units, from the last count and movements.` : `No stock count at ${place(site)} for this item, so no buffer is assumed. A count could show that less is short.`,
        srcs.length ? `New orders take ${leadD} days: the quickest supplier’s lead time and its spread.` : `No supply source on record: a lead time of ${DESK_ASSUME.leadD} days and ${DESK_ASSUME.leadSpreadD} more is assumed, with no supplier limit.`,
        inbound ? 'Inside the lead time, only inbound shipments on record are counted.' : 'Inside the lead time, what the plan needs is assumed already on order.',
        ...(meeting.assumed ? ['No monthly cycle has a meeting date ahead, so the first of next month is assumed.'] : []),
      ],
      horizonDays: HORIZON_D,
      simulated: plan.simulated || demand.simulated || supply.simulated,
    });
  }
  decisions.sort((a, b) => Number(b.timing === 'now') - Number(a.timing === 'now') || b.options[0].totalInr.mid - a.options[0].totalInr.mid);
  return { plan: { cycle: plan.cycle, grain: plan.grain, asOf: plan.asOf, status: plan.status, simulated: plan.simulated }, weeksSeen: weekStarts.length, decisions, watched };
}

/** Which way demand went: 1 up, -1 down, 0 when demand is not what left its range. */
export const checkDirection = (d: Pick<PlanningDecision, 'rate'>): -1 | 0 | 1 => (d.rate.mid > 1 ? 1 : d.rate.mid < 1 ? -1 : 0);

// ---------- the monthly decision page ----------
/** A decision's alternatives as scenarios for the monthly cycle (ibpcycle.ts), doing nothing aside: that is the plan. */
export function decisionScenarios(d: PlanningDecision): IbpScenario[] {
  return d.options
    .filter((o) => o.feasible && o.kind !== 'nothing')
    .map((o) => ({
      id: `${d.id}:${o.kind}`,
      title: `${d.sku} at ${place(d.site)}: ${o.label}`.slice(0, 200),
      kind: 'supply option' as const,
      sourceRef: `Planning desk ${d.id}`,
      assumptions: `${o.assumption} Over ${d.horizonDays} days, for this item and site only.`.slice(0, 400),
      figures: {
        service: { ...o.servicePct, unit: '%', basis: `Estimated share of demand met over ${d.horizonDays} days` },
        cost: { ...o.spendInr, unit: 'INR incremental', basis: 'Estimated extra spend, without margin lost or holding cost' },
      },
    }));
}

// ---------- practice case (sandbox only) ----------
/** The item and site of the practice jump, and the site with stock to spare. */
export const PRACTICE_JUMP = { sku: 'KES-WM-7', customer: 'E-commerce', site: 'GGN', times: 1.7, donor: 'BHW' };
type Practice = { event: { type: string } & Record<string, unknown>; key: string };
/**
 * A month of practice trading against an agreed plan: `jump` lifts one item at one site for the whole month, `wobble`
 * leaves the month as the practice history makes it. Built from the same practice parts the planning screens use:
 * history, a monthly forecast agreed as final, supply sources and counts. Refused when the workspace cannot simulate.
 */
export function practicePlanning(o: { canSimulate: boolean; now: number; kind: 'jump' | 'wobble'; by: string }): { ok: true; events: Practice[] } | { ok: false; reason: string } {
  const hist = practiceSales(o);
  if (!hist.ok) return hist;
  const out: Practice[] = [];
  let i = 0;
  const log: KernelEvent[] = [];
  const add = (xs: { event: { type: string }; key: string }[], at: number) => {
    for (const p of xs) {
      out.push(p as Practice);
      log.push({ ...p.event, id: `practice-${i++}`, aggregateId: '_demand', shipmentId: '_demand', occurredAt: at, recordedAt: at, source: 'user', actor: o.by } as unknown as KernelEvent);
    }
  };
  add(importEvents(hist.rows, 'practice history (simulated)', true), o.now - 40 * D);
  let st = projectDemand(log);
  const h = buildHistory(st, 'month', o.now);
  add(runEvents(h, forecastAll(h.series.map((s) => ({ key: s.key, y: s.y })), 'month'), true, periodStart(h.asOf!, 'month')), o.now - 39 * D);
  const plan = planFor(projectDemand(log), 'month', h.cycle!)!;
  add(finaliseEvents(plan) ?? [], o.now - 38 * D);
  const src = practiceSources({ canSimulate: true, plan });
  if (src.ok) add(src.sources.map((s) => ({ event: { type: 'SUPPLY_SOURCE_SET', supplySource: s, simulated: true }, key: `src:desk:${s.sku}|${s.site}|${s.supplier}` })), o.now - 37 * D);
  st = projectDemand(log);
  const m = practiceMonth({ canSimulate: true, now: o.now, st });
  if (!m.ok) return m;
  const J = PRACTICE_JUMP;
  const rows = m.rows.map((r) => (o.kind === 'jump' && seriesKey(r.sku, r.customer, r.site) === seriesKey(J.sku, J.customer, J.site) ? { ...r, qty: Math.round(r.qty * J.times) } : r));
  add(importEvents(rows, `practice month: ${o.kind} (simulated)`, true), o.now - 2 * D);
  add([{ event: { type: 'STOCK_COUNTED', at: o.now - D, counts: [{ site: J.site, sku: J.sku, qty: 60 }, { site: J.donor, sku: J.sku, qty: 1500 }], note: 'practice count (simulated)', sample: true }, key: `count:desk:${new Date(o.now).toISOString().slice(0, 10)}` } as unknown as Practice], o.now - D);
  return { ok: true, events: out };
}
