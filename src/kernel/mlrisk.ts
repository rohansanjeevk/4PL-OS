// ML bench, late shipment risk (#936): the table a model learns from, built from the event log.
//
//   one row        a shipment as it stood LEAD days before its planned delivery (or when it was created, for a trip
//                  shorter than that), replayed from the log, so a row holds only what was known then. Never "x days
//                  before the actual delivery": that date is the answer
//   the answer     late by the catalogue's own on-time rule (analytics.ts onTime: the mode's grace past plan, or the
//                  order's required date). A shipment counts only once its limit has passed, delivered or not: not
//                  delivered by then is late. Counting an early delivery sooner than that would fill the newest
//                  weeks with on-time shipments while those that will be late are still on the road
//   past records   late share of the lane, carrier, client and mode, over shipments whose outcome was known by then,
//                  pulled towards the overall share when there are few (PRIOR_N)
//   to score       open shipments due within LEAD days and not late yet, as they stand now
import type { KernelEvent, ShipmentState } from './types';
import { onTime, primaryMode } from './analytics';
import { shipSla } from './sla';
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
}
export interface RiskTable {
  rows: RiskRow[]; // oldest first
  open: OpenRow[];
  /** finished shipments in scope before the newest MAX_ROWS were taken */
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
  const lookAt = (s: ShipmentState) => Math.max(s.createdAt, s.plannedEta - leadD * D);
  const scoped = outcomes.filter((o) => inScope(o.s) && lookAt(o.s) < o.knownAt);
  const take = [...scoped].sort((x, y) => lookAt(x.s) - lookAt(y.s)).slice(-MAX_ROWS);
  const rec = new Records(outcomes);
  const rows: RiskRow[] = [];
  for (const o of take) {
    const at = lookAt(o.s);
    const then = a.project(o.s.events, at);
    if (!then || then.actualDelivery != null || !then.legs.length) continue;
    rec.to(at);
    rows.push({ sid: o.s.id, ref: o.s.plan.ref, at, knownAt: o.knownAt, late: o.late, x: inputs(then, at, rec), simple: simpleOf(then) });
  }
  rec.to(now);
  const open = all
    .filter((s) => s.actualDelivery == null && inScope(s) && s.createdAt <= now && s.plannedEta - leadD * D <= now && now <= limitOf(s, required(s.id)))
    .map((s) => ({ sid: s.id, ref: s.plan.ref, dueAt: s.plannedEta, x: inputs(s, now, rec) }));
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
export const BANDS: { id: Band; label: string; from: number; to: number }[] = [
  { id: 'high', label: 'High', from: 0, to: 0.2 },
  { id: 'medium', label: 'Medium', from: 0.2, to: 0.5 },
  { id: 'low', label: 'Low', from: 0.5, to: 1 },
];
export interface RiskCheck {
  tested: number;
  testedLate: number;
  from: number; // the held-back shipments were looked at from here
  to: number;
  model: { late: number; n: number; cell: Cell };
  simple: { late: number; n: number; cell: Cell };
  change: Change;
  /** how often held-back shipments in each band were late; a band is a share of the ranking, riskiest first */
  bands: { id: Band; label: string; late: number; n: number; least: number }[];
}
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
  const s = top(by((x) => x.r.simple));
  const ats = rows.map((x) => x.r.at);
  return {
    tested: rows.length,
    testedLate: rows.filter((x) => x.r.late).length,
    from: Math.min(...ats),
    to: Math.max(...ats),
    model: { late: m.late, n: m.n, cell: m.cell },
    simple: { late: s.late, n: s.n, cell: s.cell },
    change: change(RISK_FOUND, m.rr, s.rr),
    bands: BANDS.map((b) => {
      const xs = ranked.slice(cut(b.from), cut(b.to));
      return { id: b.id, label: b.label, late: xs.filter((x) => x.r.late).length, n: xs.length, least: b.id === 'low' ? -Infinity : (xs[xs.length - 1]?.score ?? Infinity) };
    }),
  };
}
/** The band of a score, by the cut-offs the held-back shipments set. */
export const bandOf = (c: RiskCheck, score: number): Band => c.bands.find((b) => score >= b.least)?.id ?? 'low';

/** Why one open shipment ranks where it does: the inputs the model leans on where this shipment is unusual, at the risky end. */
export function reasons(t: RiskTable, fit: RiskFit, x: number[], max = 2): string[] {
  const out: string[] = [];
  for (const d of fit.drivers) {
    if (out.length >= max || d.weight < 0.05 || !d.sign) continue;
    // unusual means at most a third of past shipments were as far towards the risky end as this one
    const v = x[d.input];
    const asFar = t.rows.filter((r) => (d.sign > 0 ? r.x[d.input] >= v : r.x[d.input] <= v)).length;
    if (asFar <= t.rows.length / 3) out.push(RISK_INPUTS[d.input][d.sign > 0 ? 'more' : 'less']);
  }
  return out;
}
