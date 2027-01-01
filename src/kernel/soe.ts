// S&OE: the weekly bridge from the IBP plan to execution (#719, umbrella #711).
//
// Integrated business planning agrees a monthly plan; sales and operations execution is the weekly
// check that the plan is being met, and the place short-term corrections are owned. Each week:
//
//   plan      the week's share of the IBP cycle, recorded per client, lane and site: shipments
//             planned (volume), the service target (% on time) and the freight cost planned (₹).
//             An admin records it (SOE_WEEK_PLAN_SET) with the gap thresholds for the week; a later
//             record for the same week replaces it, so a corrected plan can be re-entered
//   actual    what happened, in the same shape: shipments delivered in the week, how many were on
//             time, and their contract cost. Read from the shipments themselves (onTime in
//             analytics.ts, contractCostInr in metrics.ts — the one definitions), or recorded as
//             SOE_ACTUALS_SET when the week's actuals come from outside the OS (a TMS/WMS extract,
//             or the practice week). Recorded actuals for a week are used instead of the shipments,
//             never added to them, so nothing is counted twice. Cost is null where no rate prices
//             a shipment; an unpriced actual is said, not read as zero
//   gaps      a client, lane or site whose volume or cost is off plan by at least the threshold
//             percent, or whose service is below target by at least the threshold points. Small
//             cells are not judged: a plan under MIN_JUDGED shipments is shown but never a gap
//   actions   the short-term corrections, each with an owner and a due date: re-planning (#696),
//             the ops room, spot capacity, expedites. The bridge suggests one per gap by rule; a
//             person names the owner and records it (SOE_ACTION_SET). Nothing here books, spends
//             or contacts a client by itself
//   decisions the weekly review's decisions log (SOE_DECISION_SET) and the review itself
//             (SOE_REVIEW_HELD). A decision can be marked to carry into an IBP cycle; the carry
//             list for a cycle is those decisions plus the gaps still open, which is what the
//             monthly cycle (#711 parts 4 and 5) reads back
//
// The contract the monthly cycle reads: `projectSoe(events)`, then `bridge(state, week, actuals)`
// for plan against actual and its gaps, `carryIntoIbp(state, cycle, gaps)` for what goes back.
import type { KernelEvent, ShipmentState } from './types';
import type { FamilyId } from './eventfamily';
import type { ProcessCard } from './processhub';
import { weekOf } from './demand';

const D = 864e5;
export const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);
/** The Monday (YYYY-MM-DD, UTC) of the week a moment falls in — the same week demand planning uses. */
export const weekKey = (t: number) => isoDay(weekOf(t));
export const weekStart = (week: string) => Date.parse(`${week}T00:00:00Z`);
/** The IBP cycle (YYYY-MM) a week belongs to: the month its Monday falls in. */
export const cycleOfWeek = (week: string) => week.slice(0, 7);

/** One planned cell: a client's shipments on a lane out of a site, for one week. */
export interface SoePlanLine {
  clientId: string;
  /** lane as written, e.g. "DEL→BOM" or a lane id */
  lane: string;
  site: string;
  /** shipments planned in the week */
  volume: number;
  /** service target, % on time */
  servicePct: number;
  /** freight cost planned for the week, ₹ */
  costInr: number;
}
export interface SoeThresholds {
  /** volume off plan by at least this % is a gap */
  volumePct: number;
  /** service below target by at least this many points is a gap */
  servicePts: number;
  /** cost over plan by at least this % is a gap (under plan is shown, not a gap) */
  costPct: number;
}
export const DEFAULT_THRESHOLDS: SoeThresholds = { volumePct: 10, servicePts: 5, costPct: 10 };
/** A cell planned under this many shipments is shown but never judged a gap: too small to read. */
export const MIN_JUDGED = 5;

/** One actual cell, the same shape as a plan line so the two can be laid side by side. */
export interface SoeActualRow {
  clientId: string;
  lane: string;
  site: string;
  /** shipments delivered in the week */
  volume: number;
  /** of those, delivered on time */
  onTime: number;
  /** contract cost of the delivered shipments, ₹; null when none of them is priced */
  costInr: number | null;
  /** delivered shipments with no rate, whose cost is missing from costInr */
  unpriced?: number;
}

export const ACTION_KINDS = ['replan', 'ops-room', 'spot', 'expedite', 'other'] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];
export const ACTION_LABEL: Record<ActionKind, string> = {
  replan: 'Re-planning',
  'ops-room': 'Ops room',
  spot: 'Spot capacity',
  expedite: 'Expedite',
  other: 'Other',
};
export interface SoeAction {
  id: string;
  /** Monday of the week it was agreed in */
  week: string;
  kind: ActionKind;
  title: string;
  owner: string;
  dueAt: number;
  /** the gap it answers, `dimension:key:measure`, where it came from one */
  gapKey?: string;
  status: 'open' | 'done' | 'dropped';
  note?: string;
  simulated?: boolean;
}
export interface SoeDecision {
  id: string;
  week: string;
  title: string;
  detail: string;
  owner: string;
  /** IBP cycle (YYYY-MM) this decision is carried into, where it must change the monthly plan */
  carryToCycle?: string;
  status: 'decided' | 'carried' | 'closed';
  simulated?: boolean;
}
export interface SoeReview {
  week: string;
  heldAt: number;
  chair: string;
  note?: string;
  simulated?: boolean;
}

export type SoeEvent =
  | { type: 'SOE_WEEK_PLAN_SET'; week: string; cycle: string; lines: SoePlanLine[]; thresholds: SoeThresholds; simulated?: boolean }
  | { type: 'SOE_ACTUALS_SET'; week: string; rows: SoeActualRow[]; via: string; simulated?: boolean }
  | { type: 'SOE_ACTION_SET'; action: SoeAction | null; actionId?: string }
  | { type: 'SOE_DECISION_SET'; decision: SoeDecision | null; decisionId?: string }
  | { type: 'SOE_REVIEW_HELD'; review: SoeReview };

export const SOE_EVENT_FAMILY: Record<SoeEvent['type'], FamilyId> = {
  SOE_WEEK_PLAN_SET: 'automation',
  SOE_ACTUALS_SET: 'automation',
  SOE_ACTION_SET: 'automation',
  SOE_DECISION_SET: 'automation',
  SOE_REVIEW_HELD: 'automation',
};

// ---------- checks ----------
const WEEK = /^\d{4}-\d{2}-\d{2}$/;
const CYCLE = /^\d{4}-\d{2}$/;
const text = (s: unknown, max: number) => typeof s === 'string' && s.trim().length > 0 && s.trim().length <= max;
const num = (v: unknown, max = 1e12) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max;
export const isWeek = (w: unknown): w is string =>
  typeof w === 'string' && WEEK.test(w) && Number.isFinite(weekStart(w)) && isoDay(weekStart(w)) === w && weekKey(weekStart(w)) === w;
export function planLineErrors(l: Partial<SoePlanLine>): string[] {
  const e: string[] = [];
  if (!text(l.clientId, 40)) e.push('Name the client.');
  if (!text(l.lane, 60)) e.push('Name the lane.');
  if (!text(l.site, 60)) e.push('Name the site.');
  if (!num(l.volume, 1e6)) e.push('Planned volume is zero or more shipments.');
  if (!(typeof l.servicePct === 'number' && l.servicePct >= 0 && l.servicePct <= 100)) e.push('The service target is 0 to 100%.');
  if (!num(l.costInr)) e.push('Planned cost is zero or more rupees.');
  return e;
}
export function thresholdErrors(t: Partial<SoeThresholds>): string[] {
  const e: string[] = [];
  if (!(typeof t.volumePct === 'number' && t.volumePct > 0 && t.volumePct <= 100)) e.push('The volume threshold is above 0 and at most 100%.');
  if (!(typeof t.servicePts === 'number' && t.servicePts > 0 && t.servicePts <= 100)) e.push('The service threshold is above 0 and at most 100 points.');
  if (!(typeof t.costPct === 'number' && t.costPct > 0 && t.costPct <= 500)) e.push('The cost threshold is above 0 and at most 500%.');
  return e;
}
export function actualRowErrors(r: Partial<SoeActualRow>): string[] {
  const e: string[] = [];
  if (!text(r.clientId, 40) || !text(r.lane, 60) || !text(r.site, 60)) e.push('An actual row names its client, lane and site.');
  if (!num(r.volume, 1e6) || !num(r.onTime, 1e6)) e.push('Delivered and on-time counts are zero or more.');
  if (typeof r.volume === 'number' && typeof r.onTime === 'number' && r.onTime > r.volume) e.push('On time cannot be more than delivered.');
  if (r.costInr != null && !num(r.costInr)) e.push('Actual cost is zero or more rupees, or left unpriced.');
  return e;
}
export function actionErrors(a: Partial<SoeAction>): string[] {
  const e: string[] = [];
  if (!text(a.id, 80)) e.push('The action needs an id.');
  if (!isWeek(a.week)) e.push('The action belongs to a week (its Monday).');
  if (!a.kind || !ACTION_KINDS.includes(a.kind)) e.push('Say what kind of action it is.');
  if (!text(a.title, 200)) e.push('Say what must happen.');
  if (!text(a.owner, 80)) e.push('Every action needs an owner.');
  if (!(typeof a.dueAt === 'number' && Number.isFinite(a.dueAt) && a.dueAt > 0)) e.push('Give the action a due date.');
  if (a.status && !['open', 'done', 'dropped'].includes(a.status)) e.push('The status is open, done or dropped.');
  return e;
}
export function decisionErrors(d: Partial<SoeDecision>): string[] {
  const e: string[] = [];
  if (!text(d.id, 80)) e.push('The decision needs an id.');
  if (!isWeek(d.week)) e.push('The decision belongs to a week (its Monday).');
  if (!text(d.title, 200)) e.push('Say what was decided.');
  if (!text(d.detail, 600)) e.push('Say why, in a sentence or two.');
  if (!text(d.owner, 80)) e.push('Every decision needs an owner.');
  if (d.carryToCycle != null && !CYCLE.test(d.carryToCycle)) e.push('The cycle carried into is a month, YYYY-MM.');
  if (d.status && !['decided', 'carried', 'closed'].includes(d.status)) e.push('The status is decided, carried or closed.');
  return e;
}

// ---------- projection ----------
export interface WeekPlan {
  week: string;
  cycle: string;
  lines: SoePlanLine[];
  thresholds: SoeThresholds;
  by: string;
  at: number;
  simulated: boolean;
}
export interface SoeState {
  plans: Map<string, WeekPlan>;
  /** recorded actuals by week; where present they replace the shipments for that week */
  actuals: Map<string, { rows: SoeActualRow[]; via: string; by: string; at: number; simulated: boolean }>;
  actions: Map<string, SoeAction & { by: string; at: number }>;
  decisions: Map<string, SoeDecision & { by: string; at: number }>;
  reviews: Map<string, SoeReview & { by: string; at: number }>;
  simulated: boolean;
}
type Ev<T extends SoeEvent['type']> = Extract<KernelEvent, { type: T }>;
export function projectSoe(events: readonly KernelEvent[]): SoeState {
  const st: SoeState = { plans: new Map(), actuals: new Map(), actions: new Map(), decisions: new Map(), reviews: new Map(), simulated: false };
  for (const e of events) {
    if (e.type === 'SOE_WEEK_PLAN_SET') {
      const x = e as Ev<'SOE_WEEK_PLAN_SET'>;
      if (!isWeek(x.week) || !CYCLE.test(x.cycle ?? '') || !Array.isArray(x.lines) || x.lines.length > 500) continue;
      if (thresholdErrors(x.thresholds ?? {}).length || x.lines.some((l) => planLineErrors(l).length)) continue;
      st.plans.set(x.week, {
        week: x.week, cycle: x.cycle,
        lines: x.lines.map((l) => ({ clientId: l.clientId.trim(), lane: l.lane.trim(), site: l.site.trim(), volume: l.volume, servicePct: l.servicePct, costInr: l.costInr })),
        thresholds: { ...x.thresholds }, by: e.actor, at: e.occurredAt, simulated: !!x.simulated,
      });
      if (x.simulated) st.simulated = true;
    } else if (e.type === 'SOE_ACTUALS_SET') {
      const x = e as Ev<'SOE_ACTUALS_SET'>;
      if (!isWeek(x.week) || !Array.isArray(x.rows) || x.rows.length > 500 || x.rows.some((r) => actualRowErrors(r).length)) continue;
      st.actuals.set(x.week, {
        rows: x.rows.map((r) => ({ clientId: r.clientId.trim(), lane: r.lane.trim(), site: r.site.trim(), volume: r.volume, onTime: r.onTime, costInr: r.costInr ?? null, ...(r.unpriced ? { unpriced: r.unpriced } : {}) })),
        via: text(x.via, 80) ? x.via : 'recorded', by: e.actor, at: e.occurredAt, simulated: !!x.simulated,
      });
      if (x.simulated) st.simulated = true;
    } else if (e.type === 'SOE_ACTION_SET') {
      const x = e as Ev<'SOE_ACTION_SET'>;
      if (x.action == null) { if (x.actionId) st.actions.delete(x.actionId); continue; }
      if (actionErrors(x.action).length) continue;
      st.actions.set(x.action.id, { ...x.action, title: x.action.title.trim(), owner: x.action.owner.trim(), by: e.actor, at: e.occurredAt });
      if (x.action.simulated) st.simulated = true;
    } else if (e.type === 'SOE_DECISION_SET') {
      const x = e as Ev<'SOE_DECISION_SET'>;
      if (x.decision == null) { if (x.decisionId) st.decisions.delete(x.decisionId); continue; }
      if (decisionErrors(x.decision).length) continue;
      st.decisions.set(x.decision.id, { ...x.decision, title: x.decision.title.trim(), owner: x.decision.owner.trim(), by: e.actor, at: e.occurredAt });
      if (x.decision.simulated) st.simulated = true;
    } else if (e.type === 'SOE_REVIEW_HELD') {
      const x = e as Ev<'SOE_REVIEW_HELD'>;
      const r = x.review;
      if (!r || !isWeek(r.week) || !text(r.chair, 80) || !(r.heldAt > 0)) continue;
      st.reviews.set(r.week, { ...r, by: e.actor, at: e.occurredAt });
      if (r.simulated) st.simulated = true;
    }
  }
  return st;
}

// ---------- actuals from the shipments ----------
/** The week's delivered shipments in actual-row shape. `costOf` and `onTimeOf` are the one
 *  definitions (metrics.contractCostInr, analytics.onTime), passed in so this module stays pure
 *  and never computes either a second way. A shipment counts in the week it was delivered. */
export function actualsFromShipments(
  shipments: Iterable<ShipmentState>,
  week: string,
  costOf: (s: ShipmentState) => number | null,
  onTimeOf: (s: ShipmentState) => boolean,
): SoeActualRow[] {
  const from = weekStart(week);
  const to = from + 7 * D;
  const cells = new Map<string, SoeActualRow>();
  for (const s of shipments) {
    if (!s.actualDelivery || s.actualDelivery < from || s.actualDelivery >= to) continue;
    const lane = `${s.plan.origin}→${s.plan.destination}`;
    const key = `${s.plan.clientId}|${lane}|${s.plan.origin}`;
    const row = cells.get(key) ?? { clientId: s.plan.clientId, lane, site: s.plan.origin, volume: 0, onTime: 0, costInr: null, unpriced: 0 };
    row.volume += 1;
    if (onTimeOf(s)) row.onTime += 1;
    const cost = costOf(s);
    if (cost == null) row.unpriced = (row.unpriced ?? 0) + 1;
    else row.costInr = (row.costInr ?? 0) + cost;
    cells.set(key, row);
  }
  return [...cells.values()].sort((a, b) => `${a.clientId}${a.lane}`.localeCompare(`${b.clientId}${b.lane}`));
}

// ---------- the bridge ----------
export type Dimension = 'client' | 'lane' | 'site';
export const DIMENSIONS: Dimension[] = ['client', 'lane', 'site'];
export type Measure = 'volume' | 'service' | 'cost';
export interface BridgeCell {
  dimension: Dimension;
  key: string;
  planVolume: number;
  actualVolume: number;
  /** actual against plan, %; null where nothing was planned */
  volumeVarPct: number | null;
  /** volume-weighted service target, %; null where nothing was planned */
  planServicePct: number | null;
  /** % of delivered on time; null where nothing was delivered */
  actualServicePct: number | null;
  planCostInr: number;
  /** null where no delivered shipment is priced */
  actualCostInr: number | null;
  unpriced: number;
  costVarPct: number | null;
  /** the measures past their threshold; empty where the cell is too small to judge */
  gaps: Measure[];
  judged: boolean;
}
export interface Gap {
  /** `dimension:key:measure` — what an action's gapKey names */
  id: string;
  dimension: Dimension;
  key: string;
  measure: Measure;
  /** in words, with the figures */
  text: string;
  /** how far past the threshold, for ordering: % or points */
  over: number;
}
export interface Bridge {
  week: string;
  cycle: string;
  thresholds: SoeThresholds;
  /** where the actuals came from, in words */
  actualsVia: string;
  simulated: boolean;
  cells: Record<Dimension, BridgeCell[]>;
  gaps: Gap[];
  totals: { planVolume: number; actualVolume: number; planCostInr: number; actualCostInr: number | null; actualServicePct: number | null };
}
const pctVar = (actual: number, plan: number) => (plan > 0 ? ((actual - plan) / plan) * 100 : null);
const round1 = (n: number) => Math.round(n * 10) / 10;

function cellsFor(dimension: Dimension, plan: SoePlanLine[], actual: SoeActualRow[], t: SoeThresholds): BridgeCell[] {
  const keyOf = (x: { clientId: string; lane: string; site: string }) =>
    dimension === 'client' ? x.clientId : dimension === 'lane' ? x.lane : x.site;
  const map = new Map<string, BridgeCell & { serviceWeighted: number; onTime: number }>();
  const get = (key: string) => {
    let c = map.get(key);
    if (!c) {
      c = {
        dimension, key, planVolume: 0, actualVolume: 0, volumeVarPct: null, planServicePct: null,
        actualServicePct: null, planCostInr: 0, actualCostInr: null, unpriced: 0, costVarPct: null,
        gaps: [], judged: false, serviceWeighted: 0, onTime: 0,
      };
      map.set(key, c);
    }
    return c;
  };
  for (const l of plan) {
    const c = get(keyOf(l));
    c.planVolume += l.volume;
    c.serviceWeighted += l.servicePct * l.volume;
    c.planCostInr += l.costInr;
  }
  for (const r of actual) {
    const c = get(keyOf(r));
    c.actualVolume += r.volume;
    c.onTime += r.onTime;
    if (r.costInr != null) c.actualCostInr = (c.actualCostInr ?? 0) + r.costInr;
    c.unpriced += r.unpriced ?? 0;
  }
  const out: BridgeCell[] = [];
  for (const c of map.values()) {
    c.volumeVarPct = pctVar(c.actualVolume, c.planVolume);
    c.planServicePct = c.planVolume > 0 ? c.serviceWeighted / c.planVolume : null;
    c.actualServicePct = c.actualVolume > 0 ? (c.onTime / c.actualVolume) * 100 : null;
    c.costVarPct = c.actualCostInr == null ? null : pctVar(c.actualCostInr, c.planCostInr);
    c.judged = c.planVolume >= MIN_JUDGED;
    if (c.judged) {
      if (c.volumeVarPct != null && Math.abs(c.volumeVarPct) >= t.volumePct) c.gaps.push('volume');
      if (c.planServicePct != null && c.actualServicePct != null && c.planServicePct - c.actualServicePct >= t.servicePts) c.gaps.push('service');
      if (c.costVarPct != null && c.costVarPct >= t.costPct) c.gaps.push('cost');
    }
    const { serviceWeighted: _sw, onTime: _ot, ...cell } = c;
    out.push(cell);
  }
  return out.sort((a, b) => b.planVolume - a.planVolume || a.key.localeCompare(b.key));
}

/** Plan against actual for one week, by client, lane and site, with the gaps past threshold.
 *  `shipmentActuals` are the week's rows from the shipments; recorded actuals replace them. */
export function bridge(state: SoeState, week: string, shipmentActuals: SoeActualRow[] = []): Bridge | null {
  const plan = state.plans.get(week);
  if (!plan) return null;
  const recorded = state.actuals.get(week);
  const actual = recorded ? recorded.rows : shipmentActuals;
  const cells = {
    client: cellsFor('client', plan.lines, actual, plan.thresholds),
    lane: cellsFor('lane', plan.lines, actual, plan.thresholds),
    site: cellsFor('site', plan.lines, actual, plan.thresholds),
  };
  const gaps: Gap[] = [];
  for (const dimension of DIMENSIONS) {
    for (const c of cells[dimension]) {
      for (const measure of c.gaps) {
        const id = `${dimension}:${c.key}:${measure}`;
        if (measure === 'volume') {
          const v = c.volumeVarPct!;
          gaps.push({ id, dimension, key: c.key, measure, over: Math.abs(v) - plan.thresholds.volumePct, text: `${c.key} volume ${v >= 0 ? 'over' : 'under'} plan by ${round1(Math.abs(v))}% (${c.actualVolume} delivered against ${c.planVolume} planned)` });
        } else if (measure === 'service') {
          const miss = c.planServicePct! - c.actualServicePct!;
          gaps.push({ id, dimension, key: c.key, measure, over: miss - plan.thresholds.servicePts, text: `${c.key} service ${round1(c.actualServicePct!)}% on time against a ${round1(c.planServicePct!)}% target (${round1(miss)} points short)` });
        } else {
          gaps.push({ id, dimension, key: c.key, measure, over: c.costVarPct! - plan.thresholds.costPct, text: `${c.key} cost over plan by ${round1(c.costVarPct!)}% (₹${Math.round(c.actualCostInr!).toLocaleString('en-IN')} against ₹${Math.round(c.planCostInr).toLocaleString('en-IN')} planned${c.unpriced ? `, ${c.unpriced} delivered unpriced` : ''})` });
        }
      }
    }
  }
  gaps.sort((a, b) => b.over - a.over);
  const delivered = actual.reduce((n, r) => n + r.volume, 0);
  const onTime = actual.reduce((n, r) => n + r.onTime, 0);
  const priced = actual.filter((r) => r.costInr != null);
  return {
    week, cycle: plan.cycle, thresholds: plan.thresholds,
    actualsVia: recorded ? recorded.via : 'the shipments delivered in the week',
    simulated: plan.simulated || !!recorded?.simulated,
    cells, gaps,
    totals: {
      planVolume: plan.lines.reduce((n, l) => n + l.volume, 0),
      actualVolume: delivered,
      planCostInr: plan.lines.reduce((n, l) => n + l.costInr, 0),
      actualCostInr: priced.length ? priced.reduce((n, r) => n + (r.costInr ?? 0), 0) : null,
      actualServicePct: delivered > 0 ? (onTime / delivered) * 100 : null,
    },
  };
}

/** The rule-based short-term action a gap suggests. A person names the owner and records it;
 *  the suggestion itself books and spends nothing. */
export function suggestedAction(gap: Gap, week: string): { kind: ActionKind; title: string; dueAt: number } {
  const dueAt = weekStart(week) + 10 * D; // the Wednesday after the week ends
  if (gap.measure === 'service') return { kind: 'expedite', title: `Expedite and re-plan the late ${gap.key} shipments; agree recovery dates with the client`, dueAt };
  if (gap.measure === 'cost') return { kind: 'spot', title: `Check spot buying on ${gap.key} against contracted capacity before the next tender`, dueAt };
  return gap.text.includes('over plan')
    ? { kind: 'spot', title: `Find spot capacity for the ${gap.key} volume over plan, or move it to a quieter day`, dueAt }
    : { kind: 'replan', title: `Re-plan ${gap.key}: volume under plan — check whether demand slipped or capacity was held for nothing`, dueAt };
}

/** What goes back into the monthly IBP cycle: decisions marked to carry into it, plus the gaps
 *  from the cycle's weeks that no open or done action answers yet. */
export function carryIntoIbp(state: SoeState, cycle: string, bridges: Bridge[]): { decisions: (SoeDecision & { by: string; at: number })[]; openGaps: Gap[] } {
  const decisions = [...state.decisions.values()]
    .filter((d) => d.carryToCycle === cycle && d.status !== 'closed')
    .sort((a, b) => a.week.localeCompare(b.week) || a.at - b.at);
  const answered = new Set([...state.actions.values()].filter((a) => a.status !== 'dropped' && a.gapKey).map((a) => a.gapKey!));
  // gaps from earlier cycles' weeks that nothing answers yet are what the cycle inherits
  const openGaps = bridges.filter((b) => b.cycle < cycle).flatMap((b) => b.gaps).filter((g) => !answered.has(g.id));
  return { decisions, openGaps };
}

export const actionsFor = (state: SoeState, week: string) =>
  [...state.actions.values()].filter((a) => a.week === week).sort((a, b) => a.dueAt - b.dueAt || a.at - b.at);
/** Which short-term actions the list shows (#1988, part of #564). */
export type SoeActionQueue = 'attention' | 'open' | 'finished' | 'all';
/** The actions in one queue, by the same status and due day each row states. Needs attention is still open
 *  and past its due day — an action due today is not yet past due — so it sits inside open; finished is
 *  done or dropped, and open and finished partition the list. */
export function filterSoeActions<T extends Pick<SoeAction, 'dueAt' | 'status'>>(actions: T[], queue: SoeActionQueue, now: number): T[] {
  if (queue === 'all') return actions;
  if (queue === 'attention') return actions.filter((a) => a.status === 'open' && isoDay(a.dueAt) < isoDay(now));
  if (queue === 'open') return actions.filter((a) => a.status === 'open');
  return actions.filter((a) => a.status !== 'open');
}
export const decisionsFor = (state: SoeState, week: string) =>
  [...state.decisions.values()].filter((d) => d.week === week).sort((a, b) => a.at - b.at);
/** Every week with a plan, newest first. */
export const plannedWeeks = (state: SoeState) => [...state.plans.keys()].sort().reverse();

// ---------- the practice week (sandbox done-when) ----------
/** A simulated week that shows the whole bridge: plan against actual by client, lane and site,
 *  gaps past threshold, three actions with owners, and decisions carried into the next cycle.
 *  The week is the last complete week before `now`, so the review can be held on it. */
export function practiceWeek(now: number): {
  week: string; cycle: string; lines: SoePlanLine[]; thresholds: SoeThresholds; rows: SoeActualRow[];
  actions: SoeAction[]; decisions: SoeDecision[]; review: SoeReview;
} {
  const week = weekKey(now - 7 * D);
  const cycle = cycleOfWeek(week);
  const next = (() => { const [y, m] = cycle.split('-').map(Number); const k = y * 12 + m; return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`; })();
  const lines: SoePlanLine[] = [
    { clientId: 'KES', lane: 'DEL→BOM', site: 'DEL', volume: 40, servicePct: 95, costInr: 480_000 },
    { clientId: 'KES', lane: 'DEL→BLR', site: 'DEL', volume: 25, servicePct: 95, costInr: 350_000 },
    { clientId: 'AUR', lane: 'HYD→BOM', site: 'HYD', volume: 30, servicePct: 98, costInr: 420_000 },
    { clientId: 'NWA', lane: 'BLR→MAA', site: 'BLR', volume: 20, servicePct: 92, costInr: 180_000 },
  ];
  const rows: SoeActualRow[] = [
    // KES DEL→BOM: volume well over plan and cost over with it; service just inside the threshold
    { clientId: 'KES', lane: 'DEL→BOM', site: 'DEL', volume: 52, onTime: 47, costInr: 640_000 },
    // KES DEL→BLR: on plan
    { clientId: 'KES', lane: 'DEL→BLR', site: 'DEL', volume: 24, onTime: 23, costInr: 340_000 },
    // AUR: service well under its 98% target
    { clientId: 'AUR', lane: 'HYD→BOM', site: 'HYD', volume: 29, onTime: 25, costInr: 430_000 },
    // NWA: volume well under plan
    { clientId: 'NWA', lane: 'BLR→MAA', site: 'BLR', volume: 13, onTime: 12, costInr: 120_000 },
  ];
  const due = weekStart(week) + 10 * D;
  const actions: SoeAction[] = [
    { id: 'practice-soe-spot', week, kind: 'spot', title: 'Find spot capacity for KES DEL→BOM, or move two departures to Thursday', owner: 'Transport desk', dueAt: due, gapKey: 'lane:DEL→BOM:volume', status: 'open', simulated: true },
    { id: 'practice-soe-expedite', week, kind: 'expedite', title: 'Expedite the late AUR HYD→BOM shipments and agree recovery dates', owner: 'Control tower', dueAt: due, gapKey: 'client:AUR:service', status: 'open', simulated: true },
    { id: 'practice-soe-replan', week, kind: 'replan', title: 'Re-plan NWA BLR→MAA: check whether demand slipped or capacity was held for nothing', owner: 'Planning', dueAt: due, gapKey: 'client:NWA:volume', status: 'open', simulated: true },
  ];
  const decisions: SoeDecision[] = [
    { id: 'practice-soe-decision-capacity', week, title: 'Hold two extra trucks a week on DEL→BOM until the KES promotion ends', detail: 'Volume ran 30% over plan in the practice week; the monthly plan understates the promotion, so the next cycle must carry the higher base.', owner: 'Planning', carryToCycle: next, status: 'decided', simulated: true },
    { id: 'practice-soe-decision-aur', week, title: 'AUR service target stays 98%; the gap is execution, not the target', detail: 'Late departures from HYD, not transit, caused the misses. Carry the cause into the next cycle so supply planning sees it.', owner: 'Control tower', carryToCycle: next, status: 'decided', simulated: true },
  ];
  const review: SoeReview = { week, heldAt: weekStart(week) + 7 * D, chair: 'Planning', note: 'Practice weekly review (simulated).', simulated: true };
  return { week, cycle, lines, thresholds: { ...DEFAULT_THRESHOLDS }, rows, actions, decisions, review };
}

/** Processes hub card (#728), contributed by this module. Health is filled in by the caller from
 *  `projectSoe` + `bridge`. */
export function soeCard(health: string, attention: boolean): ProcessCard {
  return {
    id: 'soe-weekly-bridge',
    issue: 719,
    title: 'S&OE weekly bridge',
    framework: 'Sales and operations execution, the weekly bridge under integrated business planning: the monthly IBP plan is checked against the week that happened, gaps past a threshold get an owned short-term action, and what the week teaches goes back into the next monthly cycle.',
    what: 'Plan against actual by client, lane and site — volume, service and cost — with the gaps that matter flagged, short-term actions (re-planning, ops room, spot capacity, expedites) each with an owner, a decisions log from the weekly review, and the items carried into the next IBP cycle.',
    stages: ['Take the week from the IBP plan', 'Read actuals', 'Flag gaps past threshold', 'Own short-term actions', 'Log decisions', 'Carry into the monthly cycle'],
    route: 'analytics',
    click: ['S&OE weekly'],
    academyTrack: 'analytics-planning',
    health,
    attention,
  };
}
