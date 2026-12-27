// ML bench, late shipment risk (#936): the table a model learns from, built from the event log.
//
//   one row        a shipment as it stood at one moment between LEAD days before its planned delivery (or its creation,
//                  if later) and its limit, replayed from the log, so a row holds only what was known then. The moment
//                  is spread evenly, fixed by the shipment's id, and a shipment already delivered by then is left out:
//                  that is how the open shipments it will score are met. Looking at all of them exactly LEAD days out
//                  taught it nothing about trips under way, and it called nearly every open one high risk.
//                  Never "x days before the actual delivery": that date is the answer
//   the answer     late by the catalogue's own on-time rule (analytics.ts onTime: the mode's grace past plan, or the
//                  order's required date). A shipment counts only once its limit has passed, delivered or not: not
//                  delivered by then is late. Counting an early delivery sooner than that would fill the newest
//                  weeks with on-time shipments while those that will be late are still on the road
//   past records   late share of the lane, carrier, client and mode, over shipments whose outcome was known by then,
//                  pulled towards the overall share when there are few (PRIOR_N)
//   to score       open shipments due within LEAD days and not late yet, as they stand now
//   used           the way the bench recommends: the delay already showing, and the model only when change() calls it
//                  better on the shipments held back (#1269). The screen shows both; the headline and the watch follow it
import type { KernelEvent, ShipmentState } from './types';
import { onTime, primaryMode } from './analytics';
import { shipSla } from './sla';
import { hash, rng } from './ids';
import { canonicalRef } from './ref';
import { change, RISK_FOUND, riskRows, type Cell, type Change } from './metrics';
import type { RiskFit, RiskJob } from './work/mlforest';

const H = 3600_000;
const D = 24 * H;
export const LEADS_D = [1, 3, 7] as const;
/** a week leaves time to act. On practice data the model ranks about as well as the delay already showing, at any lead */
export const DEFAULT_LEAD_D = 7;
/** the newest shipments used; training time grows faster than the number of rows */
export const MAX_ROWS = 600;
/** fewer finished shipments than this, or fewer of either outcome than MIN_EACH, and nothing is trained */
export const MIN_ROWS = 80;
export const MIN_EACH = 15;
const PRIOR_N = 8;

/** What the model may use, in the order of a row. `more` and `less` finish the sentence "…is more often late when". */
export const RISK_INPUTS = [
  { id: 'delay', label: 'Delay already showing', unit: 'h', more: 'the delay already showing is long', less: 'little delay is showing' },
  { id: 'overdue', label: 'Steps overdue', unit: 'steps', more: 'planned steps have passed with nothing reported', less: 'every step is reported' },
  { id: 'silence', label: 'Time since the last update', unit: 'h', more: 'it has gone quiet', less: 'updates are recent' },
  { id: 'disruptions', label: 'Disruptions reported', unit: '', more: 'a disruption has been reported', less: 'no disruption is reported' },
  { id: 'lane', label: 'The lane’s record', unit: '%', more: 'its lane has often been late', less: 'its lane is usually on time' },
  { id: 'carrier', label: 'The carrier’s record', unit: '%', more: 'its carrier has often been late', less: 'its carrier is usually on time' },
  { id: 'client', label: 'The client’s record', unit: '%', more: 'this client’s shipments have often been late', less: 'this client’s shipments are usually on time' },
  { id: 'mode', label: 'The mode’s record', unit: '%', more: 'its mode has often been late', less: 'its mode is usually on time' },
  { id: 'planned', label: 'Planned door-to-door time', unit: 'days', more: 'the trip is long', less: 'the trip is short' },
  { id: 'legs', label: 'Hand-overs between carriers', unit: 'legs', more: 'it changes hands more often', less: 'it changes hands less often' },
  { id: 'weight', label: 'Weight', unit: 'kg', more: 'it is heavy', less: 'it is light' },
] as const;
export type RiskInputId = (typeof RISK_INPUTS)[number]['id'];

export interface RiskScope {
  client?: string;
  mode?: string;
}
export interface RiskRow {
  sid: string;
  ref: string;
  at: number; // when the shipment is looked at
  knownAt: number; // when its outcome was known
  late: boolean;
  x: number[];
  /** the simple way to rank risk without a model: the delay already showing, as a share of what is allowed */
  simple: number;
}
export interface OpenRow {
  sid: string;
  ref: string;
  dueAt: number;
  x: number[];
  simple: number;
}
export interface RiskTable {
  rows: RiskRow[]; // oldest first
  open: OpenRow[];
  /** finished shipments in scope, before those delivered by their look and any past MAX_ROWS were left out */
  finished: number;
  late: number;
  /** why there is not enough to train on, or null */
  short: string | null;
}

const laneOf = (s: ShipmentState) => `${s.plan.origin}>${s.plan.destination}`;
const carrierOf = (s: ShipmentState) => {
  const l = s.legs.find((x) => x.mode === primaryMode(s)) ?? s.legs[0];
  return l ? canonicalRef('party', l.partyId) : '';
};
/** Until when this shipment still counts as on time. */
const limitOf = (s: ShipmentState, required?: number) => required ?? s.plannedEta + shipSla(s).etaDriftH * H;

interface Outcome {
  s: ShipmentState;
  late: boolean;
  knownAt: number;
}
/** The outcome of a shipment, known once its limit has passed; null before that, even when it is delivered. */
export function outcomeOf(s: ShipmentState, now: number, required?: number): Outcome | null {
  const limit = limitOf(s, required);
  return now > limit ? { s, late: !onTime(s, required), knownAt: limit } : null; // onTime is false while undelivered
}

/** Late shares of past shipments by group, moved forward in time so a row never sees an outcome from its own future. */
class Records {
  private i = 0;
  private all = { n: 0, late: 0 };
  private by = new Map<string, { n: number; late: number }>();
  private sorted: Outcome[];
  constructor(outcomes: Outcome[]) {
    this.sorted = [...outcomes].sort((a, b) => a.knownAt - b.knownAt);
  }
  private static keys = (s: ShipmentState) => [`l|${laneOf(s)}`, `c|${carrierOf(s)}`, `k|${s.plan.clientId}`, `m|${primaryMode(s)}`];
  /** count every outcome known before t; t must not go backwards */
  to(t: number) {
    for (; this.i < this.sorted.length && this.sorted[this.i].knownAt < t; this.i++) {
      const o = this.sorted[this.i];
      this.all.n++;
      if (o.late) this.all.late++;
      for (const k of Records.keys(o.s)) {
        const g = this.by.get(k) ?? { n: 0, late: 0 };
        g.n++;
        if (o.late) g.late++;
        this.by.set(k, g);
      }
    }
  }
  of(s: ShipmentState): number[] {
    const base = this.all.n ? this.all.late / this.all.n : 0;
    return Records.keys(s).map((k) => {
      const g = this.by.get(k) ?? { n: 0, late: 0 };
      return Math.round(((g.late + PRIOR_N * base) / (g.n + PRIOR_N)) * 1000) / 10;
    });
  }
}

/** One row's inputs from the shipment as it stood at `t`; `rec` has been moved to `t`. */
function inputs(then: ShipmentState, t: number, rec: Records): number[] {
  const steps = then.legs.flatMap((l) => l.milestones);
  const overdue = steps.filter((m) => m.act == null && m.plannedAt < t).length;
  const [lane, carrier, client, mode] = rec.of(then);
  const r1 = (v: number) => Math.round(v * 10) / 10;
  return [
    r1((then.predictedEta - then.plannedEta) / H),
    overdue,
    r1(Math.min(24 * 14, Math.max(0, (t - then.lastEventAt) / H))),
    then.disruptions.length,
    lane,
    carrier,
    client,
    mode,
    r1((then.plannedEta - (steps[0]?.plannedAt ?? then.createdAt)) / D),
    then.legs.length,
    Math.round(then.plan.weightKg || 0),
  ];
}
const simpleOf = (then: ShipmentState) => (then.predictedEta - then.plannedEta) / H / Math.max(1, shipSla(then).etaDriftH);

const lookFrom = (s: ShipmentState, leadD: number) => Math.max(s.createdAt, s.plannedEta - leadD * D);
/** The moment a past shipment is looked at: spread evenly over the time it could be asked about, never read from its outcome. */
export const lookAt = (s: ShipmentState, leadD: number, limit: number): number => {
  const from = lookFrom(s, leadD);
  return Math.floor(from + rng(Number.parseInt(hash(s.id).slice(0, 8), 36) >>> 0)() * (limit - from));
};

/** The date each shipment's orders need it by, where it carries orders. */
export function requiredDates(loads: Iterable<{ shipmentId?: string; orderIds: string[] }>, orders: Map<string, { requiredAt?: number }>): Map<string, number> {
  const m = new Map<string, number>();
  for (const l of loads) {
    if (!l.shipmentId) continue;
    const by = Math.min(...l.orderIds.map((id) => orders.get(id)?.requiredAt ?? Infinity));
    if (Number.isFinite(by)) m.set(l.shipmentId, by);
  }
  return m;
}

export interface RiskArgs {
  ships: Iterable<ShipmentState>;
  now: number;
  leadD: number;
  scope?: RiskScope;
  /** the order's required date per shipment, where it came from an order */
  required?: (id: string) => number | undefined;
  /** the shipment as its log stood at a moment (projector.ts) */
  project: (events: KernelEvent[], asOf: number) => ShipmentState | undefined;
}
export function buildRisk(a: RiskArgs): RiskTable {
  const { now, leadD } = a;
  const required = a.required ?? (() => undefined);
  const inScope = (s: ShipmentState) => (!a.scope?.client || s.plan.clientId === a.scope.client) && (!a.scope?.mode || primaryMode(s) === a.scope.mode);
  const all = [...a.ships].filter((s) => s.legs.length > 0);
  // past records come from every shipment; the rows only from those in scope
  const outcomes = all.map((s) => outcomeOf(s, now, required(s.id))).filter((o): o is Outcome => !!o);
  const scoped = outcomes
    .filter((o) => inScope(o.s) && lookFrom(o.s, leadD) < o.knownAt)
    .map((o) => ({ o, at: lookAt(o.s, leadD, o.knownAt) }))
    .sort((x, y) => y.at - x.at);
  // newest first until there are enough, then oldest first for the past records
  const take: { o: Outcome; at: number; then: ShipmentState }[] = [];
  for (const { o, at } of scoped) {
    if (take.length >= MAX_ROWS) break;
    const then = a.project(o.s.events, at);
    if (then && then.actualDelivery == null && then.legs.length) take.push({ o, at, then });
  }
  const rec = new Records(outcomes);
  const rows: RiskRow[] = [];
  for (const { o, at, then } of take.reverse()) {
    rec.to(at);
    rows.push({ sid: o.s.id, ref: o.s.plan.ref, at, knownAt: o.knownAt, late: o.late, x: inputs(then, at, rec), simple: simpleOf(then) });
  }
  rec.to(now);
  const open = all
    .filter((s) => s.actualDelivery == null && inScope(s) && s.createdAt <= now && lookFrom(s, leadD) <= now && now <= limitOf(s, required(s.id)))
    .map((s) => ({ sid: s.id, ref: s.plan.ref, dueAt: s.plannedEta, x: inputs(s, now, rec), simple: simpleOf(s) }));
  const late = rows.filter((r) => r.late).length;
  const short =
    rows.length < MIN_ROWS
      ? `${rows.length} finished shipments; a model needs at least ${MIN_ROWS}.`
      : Math.min(late, rows.length - late) < MIN_EACH
        ? `Only ${Math.min(late, rows.length - late)} of the ${rows.length} finished shipments were ${late < rows.length - late ? 'late' : 'on time'}; a model needs at least ${MIN_EACH} of each to tell them apart.`
        : null;
  return { rows, open, finished: scoped.length, late, short };
}

/** The table as the engine takes it. */
export const riskJob = (t: RiskTable, seed: number): RiskJob => ({
  x: t.rows.map((r) => r.x),
  y: t.rows.map((r) => (r.late ? 1 : 0)),
  at: t.rows.map((r) => r.at),
  knownAt: t.rows.map((r) => r.knownAt),
  open: t.open.map((o) => o.x),
  seed,
});

export type Band = 'high' | 'medium' | 'low';
export type RiskWay = 'model' | 'simple';
/**
 * High is as risky as the riskiest fifth of past shipments; medium is the riskier half. By the model, high is also more
 * likely late than not. By the delay showing, neither is ever given to a shipment with no delay.
 */
export const BANDS: { id: Band; label: string; share: number; floor: Record<RiskWay, number> }[] = [
  { id: 'high', label: 'High', share: 0.2, floor: { model: 0.5, simple: 0.01 } },
  { id: 'medium', label: 'Medium', share: 0.5, floor: { model: 0, simple: 0.01 } },
  { id: 'low', label: 'Low', share: 1, floor: { model: 0, simple: 0 } },
];
/** One risk level: its cut-off, and how often held-back shipments in it were late. */
export interface Level {
  id: Band;
  label: string;
  late: number;
  n: number;
  least: number;
}
export interface RiskCheck {
  tested: number;
  testedLate: number;
  from: number; // the held-back shipments were looked at from here
  to: number;
  model: { late: number; n: number; cell: Cell };
  simple: { late: number; n: number; cell: Cell };
  change: Change;
  /** the way recommended, and used by a watch: the model only when it is clearly better */
  used: RiskWay;
  /** each way's risk levels, by the same cut-offs the open shipments get */
  levels: Record<RiskWay, Level[]>;
}
const levelOf = (cuts: { id: Band; least: number }[], score: number): Band => cuts.find((b) => score >= b.least)?.id ?? 'low';
/** The model beside the simple way of ranking, on the shipments held back. */
export function judgeRisk(t: RiskTable, fit: RiskFit, ships: Map<string, ShipmentState>): RiskCheck {
  const rows = fit.test.map((p) => ({ r: t.rows[p.row], score: p.score }));
  const by = (f: (x: (typeof rows)[number]) => number) => [...rows].sort((a, b) => f(b) - f(a) || (a.r.sid < b.r.sid ? -1 : 1));
  const ranked = by((x) => x.score);
  const cut = (q: number) => Math.round(rows.length * q);
  const top = (xs: typeof rows) => {
    const picked = xs.slice(0, cut(0.2)).flatMap((x) => (ships.has(x.r.sid) ? [{ s: ships.get(x.r.sid)!, late: x.r.late }] : []));
    const rr = riskRows(picked);
    return { late: picked.filter((x) => x.late).length, n: picked.length, rr, cell: RISK_FOUND.calc(rr) };
  };
  const m = top(ranked);
  const plain = by((x) => x.r.simple);
  const s = top(plain);
  const ats = rows.map((x) => x.r.at);
  const levels = (way: RiskWay, order: typeof rows, of: (x: (typeof rows)[number]) => number): Level[] => {
    const cuts = BANDS.map((b) => {
      const at = order[cut(b.share) - 1];
      return { id: b.id, label: b.label, least: b.id === 'low' ? -Infinity : Math.max(b.floor[way], at ? of(at) : Infinity) };
    });
    return cuts.map((b) => {
      const xs = rows.filter((x) => levelOf(cuts, of(x)) === b.id);
      return { ...b, late: xs.filter((x) => x.r.late).length, n: xs.length };
    });
  };
  const verdict = change(RISK_FOUND, m.rr, s.rr);
  return {
    tested: rows.length,
    testedLate: rows.filter((x) => x.r.late).length,
    from: Math.min(...ats),
    to: Math.max(...ats),
    model: { late: m.late, n: m.n, cell: m.cell },
    simple: { late: s.late, n: s.n, cell: s.cell },
    change: verdict,
    used: verdict.verdict === 'better' ? 'model' : 'simple',
    levels: { model: levels('model', ranked, (x) => x.score), simple: levels('simple', plain, (x) => x.r.simple) },
  };
}
/** The risk level of a score from one way, by the cut-offs the held-back shipments set for it. */
export const bandOf = (c: RiskCheck, way: RiskWay, score: number): Band => levelOf(c.levels[way], score);

export type RankedOpen = OpenRow & { score: number; band: Band };
/** The open shipments by one way, riskiest first: the way recommended unless another is asked for. */
export function rankOpen(t: RiskTable, fit: RiskFit, c: RiskCheck, way: RiskWay = c.used): RankedOpen[] {
  return t.open
    .map((o, i) => {
      const score = way === 'model' ? fit.open[i] : o.simple;
      return { ...o, score, band: bandOf(c, way, score) };
    })
    .sort((a, b) => b.score - a.score || (a.sid < b.sid ? -1 : 1));
}

/** inputs where either end can be the risky one; for the rest only the high end is a reason */
const SHAPE = new Set<RiskInputId>(['planned', 'legs', 'weight']);
/** Why one open shipment ranks where it does: the inputs the model leans on where this shipment is unusual, at the risky end. */
export function reasons(t: RiskTable, fit: RiskFit, x: number[], max = 2): string[] {
  const out: string[] = [];
  for (const d of fit.drivers) {
    if (out.length >= max || d.weight < 0.05 || !d.sign) continue;
    if (d.sign < 0 && !SHAPE.has(RISK_INPUTS[d.input].id)) continue; // "little delay is showing" is no reason to worry
    // unusual means at most a third of past shipments were as far towards the risky end as this one
    const v = x[d.input];
    const asFar = t.rows.filter((r) => (d.sign > 0 ? r.x[d.input] >= v : r.x[d.input] <= v)).length;
    if (asFar <= t.rows.length / 3) out.push(RISK_INPUTS[d.input][d.sign > 0 ? 'more' : 'less']);
  }
  return out;
}
const span = (h: number) => (h >= 48 ? `${Math.round(h / 24)} days` : h >= 1 ? `${Math.round(h)} h` : 'under 1 h');
/** What stands out about one open shipment. Ranked by the delay showing, that delay comes first, then what the model would add. */
export function standsOut(t: RiskTable, fit: RiskFit, c: RiskCheck, o: OpenRow, way: RiskWay = c.used, max = 2): string[] {
  if (way === 'model') return reasons(t, fit, o.x, max);
  const delayH = o.x[0];
  const own = o.simple > 0 ? [`running ${span(delayH)} behind plan, with ${span(delayH / o.simple)} allowed`] : [];
  const rest = reasons(t, fit, o.x, max + 1).filter((r) => r !== RISK_INPUTS[0].more);
  return [...own, ...rest].slice(0, max);
}
