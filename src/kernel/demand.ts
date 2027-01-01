// Demand planning by SKU, customer and site (#712, IBP part 1).
//
//   history     sales rows (SKU, customer, site, date, quantity) imported from a spreadsheet as
//               DEMAND_HISTORY_IMPORTED events, 500 rows to an event. A later row for the same SKU, customer, site
//               and date replaces the earlier one, so a corrected file can be imported again. Order lines in the
//               OS can count too (customer = the order's client, site = its origin, date = its required date),
//               only for a SKU, customer and site with no imported history, so nothing is counted twice
//   as of       the period after the last imported row, never later than the current period: the current,
//               incomplete period is never forecast from. Order lines count up to the same point
//   series      quantities per week (Monday to Sunday, UTC) or calendar month from the series' first sale to the
//               as-of, zeros where nothing sold. A row counts in the period its date falls in
//   statistical the methods and their choice are in demandfc.ts; a run is recorded as DEMAND_FORECAST_RUN for a
//               planning cycle (the calendar month of the as-of) and grain
//   override    DEMAND_OVERRIDE_SET: a new figure for one series and period of a cycle, with a reason, the team it
//               came from and, as the event's actor, who. An override moves the range with it (the width stays
//               the method's)
//   consensus   statistical, override and final per series and period: the draft until DEMAND_PLAN_FINALISED
//               records the plan as it stands; after that the cycle's plan is that record
//   accuracy    each closed period against the last plan finalised for it before or at its start: weighted MAPE,
//               bias and forecast value added (metrics.ts `demandAccuracy`), by SKU and by planner
//   client      a client comments on its own consensus forecast (#733, IBP part 1b): the comment is a
//               DEMAND_CLIENT_PROPOSAL_SET for one of its own series and period, with the figure it proposes.
//               It changes nothing by itself. A planner accepts or declines it (DEMAND_CLIENT_PROPOSAL_DECIDED);
//               only an accepted proposal becomes a DEMAND_OVERRIDE_SET, with team 'client' and the client named
//               as its source. `clientForecastLines` is the client-safe view a portal may show: that client's
//               consensus lines with their ranges, and no other client's. Copying those lines into
//               `client_events`, the client-writable row-level security and the portal panel are the code
//               session's part of #733 (#1043): a planner shares a client's lines (DEMAND_FORECAST_SHARED, rebuilt
//               by the database's `client_safe` from named fields), the client proposes through the database
//               function `propose_portal_forecast`, which writes DEMAND_CLIENT_PROPOSAL_SET only for a series and
//               period of its own latest shared draft (supabase/migrations/20261222230000_demand_client_proposal.sql),
//               and `portalForecast` is what the portal shows. The team can still record a comment on its behalf
//
// The contract other IBP parts read (#713 to #716): `planLines(state, grain, cycle?)` gives one PlanLine per
// series and period with stat, lo, hi, final, the override and whether it is final; `projectDemand` is the state.
import type { KernelEvent } from './types';
import { dateFormat } from './intl';
import type { FamilyId } from './eventfamily';
import { hash, rng } from './ids';
import { demandAccuracy, type DemandAccuracy, type DemandPair } from './metrics';
import { HORIZON, METHOD_LABEL, type Grain, type Method, type SeriesForecast } from './demandfc';

export type { Grain } from './demandfc';
const D = 864e5;
const W = 7 * D;

export interface SalesRow {
  sku: string;
  customer: string;
  site: string;
  /** YYYY-MM-DD */
  date: string;
  qty: number;
}
export const OVERRIDE_TEAMS = ['sales', 'marketing', 'demand planning', 'operations', 'client'] as const;
export type OverrideTeam = (typeof OVERRIDE_TEAMS)[number];
export const OVERRIDE_REASONS = ['promotion', 'new listing', 'lost listing', 'price change', 'customer forecast', 'supply limit', 'one-off order', 'other'] as const;

/** One series' recorded statistical forecast: [period, mid, lo, hi] per period ahead. */
export interface RunSeries {
  key: string;
  method: Method;
  form: string;
  scores: { method: Method; mae: number }[];
  ahead: [string, number, number, number][];
}
export interface FinalLine {
  key: string;
  period: string;
  stat: number;
  lo: number;
  hi: number;
  final: number;
  override?: { by: string; reason: string; team: OverrideTeam; sourceClient?: string };
}
export type DemandEvent =
  | { type: 'DEMAND_HISTORY_IMPORTED'; batchId: string; rows: SalesRow[]; via: string; simulated?: boolean }
  | { type: 'DEMAND_FORECAST_RUN'; runId: string; cycle: string; grain: Grain; asOf: string; part: number; parts: number; series: RunSeries[]; tooShort: string[]; simulated?: boolean }
  | { type: 'DEMAND_OVERRIDE_SET'; cycle: string; grain: Grain; key: string; period: string; qty: number | null; reason: string; team: OverrideTeam; sourceClient?: string }
  | { type: 'DEMAND_CLIENT_PROPOSAL_SET'; proposalId: string; cycle: string; grain: Grain; key: string; period: string; qty: number; comment: string; client: string; simulated?: boolean }
  | { type: 'DEMAND_CLIENT_PROPOSAL_DECIDED'; proposalId: string; decision: 'accepted' | 'declined'; note: string }
  | { type: 'DEMAND_FORECAST_SHARED'; client: string; cycle: string; grain: Grain; status: 'draft' | 'final'; lines: SharedForecastLine[] }
  | { type: 'DEMAND_PLAN_FINALISED'; cycle: string; grain: Grain; runId: string; asOf: string; part: number; parts: number; lines: FinalLine[]; simulated?: boolean };

export const DEMAND_EVENT_FAMILY: Record<DemandEvent['type'], FamilyId> = {
  DEMAND_HISTORY_IMPORTED: 'orders',
  DEMAND_FORECAST_RUN: 'automation',
  DEMAND_OVERRIDE_SET: 'automation',
  DEMAND_CLIENT_PROPOSAL_SET: 'orders',
  DEMAND_CLIENT_PROPOSAL_DECIDED: 'automation',
  DEMAND_FORECAST_SHARED: 'exceptions',
  DEMAND_PLAN_FINALISED: 'automation',
};

// ---------- periods ----------
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const dayMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
export const weekOf = (t: number) => {
  const d = Math.floor(t / D) * D;
  return d - ((new Date(d).getUTCDay() + 6) % 7) * D;
};
/** The period a date (YYYY-MM-DD or ms) falls in: the Monday of its week, or YYYY-MM. */
export function periodOf(date: string | number, grain: Grain): string {
  const t = typeof date === 'number' ? date : dayMs(date);
  return grain === 'week' ? iso(weekOf(t)) : iso(t).slice(0, 7);
}
export function periodStart(p: string, grain: Grain): number {
  return grain === 'week' ? dayMs(p) : dayMs(`${p}-01`);
}
export function addPeriods(p: string, grain: Grain, n: number): string {
  if (grain === 'week') return iso(dayMs(p) + n * W);
  const [y, m] = p.split('-').map(Number);
  const k = y * 12 + (m - 1) + n;
  return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`;
}
/** Days in a period: 7 for a week, the month's days otherwise. */
export const periodDays = (p: string, grain: Grain) => (grain === 'week' ? 7 : Math.round((periodStart(addPeriods(p, 'month', 1), 'month') - periodStart(p, 'month')) / D));
export const cycleOf = (asOf: string, grain: Grain) => iso(periodStart(asOf, grain)).slice(0, 7);
export const seriesKey = (sku: string, customer: string, site: string) => `${sku}|${customer}|${site}`;
export const splitKey = (key: string) => {
  const [sku, customer, site] = key.split('|');
  return { sku, customer, site };
};
export const PERIOD_LABEL = (p: string, grain: Grain) =>
  grain === 'week' ? `w/c ${dateFormat('en-GB', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' }).format(dayMs(p))}` : dateFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(dayMs(`${p}-01`));

// ---------- checks ----------
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (s: string) => DATE.test(s) && iso(dayMs(s)) === s;
const text = (s: unknown, max: number) => typeof s === 'string' && s.trim().length > 0 && s.trim().length <= max;
export function rowErrors(r: Partial<SalesRow>): string[] {
  const e: string[] = [];
  if (!text(r.sku, 60)) e.push('The SKU is missing.');
  if (!text(r.customer, 120)) e.push('The customer is missing.');
  if (!text(r.site, 60)) e.push('The site is missing.');
  if (!r.date || !isDate(r.date)) e.push('The date is not a date.');
  if (!(typeof r.qty === 'number' && Number.isFinite(r.qty) && r.qty >= 0 && r.qty <= 1e9)) e.push('The quantity must be zero or more.');
  return e;
}
const ok = (r: SalesRow) => rowErrors(r).length === 0;

// ---------- the spreadsheet reader ----------
export const SALES_FIELDS = [
  { key: 'sku', label: 'SKU', required: true, aliases: ['sku', 'item', 'item code', 'material', 'product code', 'part number', 'article'] },
  { key: 'customer', label: 'Customer', required: true, aliases: ['customer', 'customer name', 'client', 'account', 'sold to', 'ship to', 'channel'] },
  { key: 'site', label: 'Site', required: true, aliases: ['site', 'warehouse', 'dc', 'plant', 'ship from', 'location', 'depot'] },
  { key: 'date', label: 'Date', required: true, aliases: ['date', 'invoice date', 'order date', 'ship date', 'period', 'week', 'month', 'billing date'], hint: 'a day, or a month as YYYY-MM (counted on its first day)' },
  { key: 'qty', label: 'Quantity', required: true, aliases: ['qty', 'quantity', 'units', 'sales qty', 'sold', 'volume', 'demand', 'cases'] },
];
/** A cell to YYYY-MM-DD: ISO days, YYYY-MM, day-month-year with - / or ., or an Excel serial. */
export function readDate(raw: string): string | null {
  const s = raw.trim();
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return okYmd(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{4})-(\d{1,2})$/))) return okYmd(+m[1], +m[2], 1);
  if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/))) return okYmd(+m[3], +m[2], +m[1]);
  if (/^\d+(\.\d+)?$/.test(s) && +s > 20000 && +s < 80000) return iso(Math.round((+s - 25569) * D));
  return null;
}
function okYmd(y: number, mo: number, d: number): string | null {
  const t = Date.UTC(y, mo - 1, d);
  const out = iso(t);
  return out === `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` ? out : null;
}
/** Records (header -> cell) to sales rows, every row checked; quantities may carry thousands separators. */
export function readSales(records: { row: number; r: Record<string, string> }[], mapping: Record<string, string>): { rows: SalesRow[]; errors: { row: number; message: string }[] } {
  const rows: SalesRow[] = [];
  const errors: { row: number; message: string }[] = [];
  for (const { row, r } of records) {
    const get = (k: string) => (mapping[k] ? String(r[mapping[k]] ?? '').trim() : '');
    const q = get('qty').replace(/[,\s]/g, '');
    const x: SalesRow = { sku: get('sku'), customer: get('customer'), site: get('site'), date: readDate(get('date')) ?? '', qty: q === '' ? NaN : Number(q) };
    const e = rowErrors(x);
    if (e.length) errors.push({ row, message: e.join(' ') });
    else rows.push(x);
  }
  return { rows, errors };
}
/** The import's events, 500 rows to an event, each with its record key. */
export function importEvents(rows: SalesRow[], via: string, simulated: boolean): { event: Extract<DemandEvent, { type: 'DEMAND_HISTORY_IMPORTED' }>; key: string }[] {
  const out: { event: Extract<DemandEvent, { type: 'DEMAND_HISTORY_IMPORTED' }>; key: string }[] = [];
  for (let i = 0; i < rows.length; i += 500) {
    const part = rows.slice(i, i + 500);
    const batchId = `dh_${hash(JSON.stringify(part))}`;
    out.push({ event: { type: 'DEMAND_HISTORY_IMPORTED', batchId, rows: part, via: via.slice(0, 120), ...(simulated ? { simulated: true } : {}) }, key: batchId });
  }
  return out;
}

// ---------- projection ----------
export interface Run {
  runId: string;
  cycle: string;
  grain: Grain;
  asOf: string;
  at: number;
  by: string;
  series: Map<string, RunSeries>;
  tooShort: string[];
  simulated: boolean;
  complete: boolean;
}
export interface Override {
  qty: number;
  reason: string;
  team: OverrideTeam;
  /** the client an accepted client proposal came from (#733), when team is 'client' */
  sourceClient?: string;
  by: string;
  at: number;
}
export interface ClientProposal {
  proposalId: string;
  cycle: string;
  grain: Grain;
  key: string;
  period: string;
  qty: number;
  comment: string;
  client: string;
  by: string;
  at: number;
  simulated: boolean;
  status: 'pending' | 'accepted' | 'declined';
  decidedBy?: string;
  decidedAt?: number;
  decisionNote?: string;
}
export interface Final {
  cycle: string;
  grain: Grain;
  runId: string;
  asOf: string;
  at: number;
  by: string;
  lines: FinalLine[];
  complete: boolean;
}
export interface DemandState {
  /** imported rows by SKU, customer, site and date; a later import replaces */
  rows: Map<string, SalesRow>;
  simulated: boolean;
  batches: number;
  runs: Map<string, Run>;
  /** `${cycle}|${grain}|${key}|${period}` */
  overrides: Map<string, Override>;
  /** `${cycle}|${grain}` */
  finals: Map<string, Final>;
  /** by proposalId (#733) */
  proposals: Map<string, ClientProposal>;
}
type Ev<T extends DemandEvent['type']> = Extract<KernelEvent, { type: T }>;
const ovKey = (cycle: string, grain: Grain, key: string, period: string) => `${cycle}|${grain}|${key}|${period}`;
const okGrain = (g: unknown): g is Grain => g === 'week' || g === 'month';
export function projectDemand(events: readonly KernelEvent[]): DemandState {
  const st: DemandState = { rows: new Map(), simulated: false, batches: 0, runs: new Map(), overrides: new Map(), finals: new Map(), proposals: new Map() };
  const runParts = new Map<string, Set<number>>();
  const finalParts = new Map<string, Set<number>>();
  for (const e of events) {
    if (e.type === 'DEMAND_HISTORY_IMPORTED') {
      const x = e as Ev<'DEMAND_HISTORY_IMPORTED'>;
      if (!Array.isArray(x.rows)) continue;
      st.batches++;
      if (x.simulated) st.simulated = true;
      for (const r of x.rows) if (r && ok(r)) st.rows.set(`${seriesKey(r.sku, r.customer, r.site)}|${r.date}`, { sku: r.sku.trim(), customer: r.customer.trim(), site: r.site.trim(), date: r.date, qty: r.qty });
    } else if (e.type === 'DEMAND_FORECAST_RUN') {
      const x = e as Ev<'DEMAND_FORECAST_RUN'>;
      if (!x.runId || !okGrain(x.grain) || !Array.isArray(x.series)) continue;
      const run: Run = st.runs.get(x.runId) ?? { runId: x.runId, cycle: x.cycle, grain: x.grain, asOf: x.asOf, at: e.occurredAt, by: e.actor, series: new Map(), tooShort: [], simulated: !!x.simulated, complete: false };
      for (const s of x.series) if (s?.key && Array.isArray(s.ahead)) run.series.set(s.key, s);
      run.tooShort.push(...(x.tooShort ?? []));
      const parts = runParts.get(x.runId) ?? new Set();
      parts.add(x.part);
      runParts.set(x.runId, parts);
      run.complete = parts.size >= (x.parts || 1);
      st.runs.set(x.runId, run);
    } else if (e.type === 'DEMAND_OVERRIDE_SET') {
      const x = e as Ev<'DEMAND_OVERRIDE_SET'>;
      if (!okGrain(x.grain) || !x.key || !x.period || !x.cycle) continue;
      const k = ovKey(x.cycle, x.grain, x.key, x.period);
      if (st.finals.get(`${x.cycle}|${x.grain}`)?.complete) continue; // a final plan is not changed afterwards
      if (x.qty == null) st.overrides.delete(k);
      else if (Number.isFinite(x.qty) && x.qty >= 0 && text(x.reason, 400) && (OVERRIDE_TEAMS as readonly string[]).includes(x.team)) st.overrides.set(k, { qty: x.qty, reason: x.reason.trim(), team: x.team, ...(text(x.sourceClient, 120) ? { sourceClient: x.sourceClient!.trim() } : {}), by: e.actor, at: e.occurredAt });
    } else if (e.type === 'DEMAND_CLIENT_PROPOSAL_SET') {
      const x = e as Ev<'DEMAND_CLIENT_PROPOSAL_SET'>;
      if (!x.proposalId || st.proposals.has(x.proposalId)) continue; // the first record of a proposal stands
      if (proposalErrors(x).length) continue;
      st.proposals.set(x.proposalId, {
        proposalId: x.proposalId, cycle: x.cycle, grain: x.grain, key: x.key, period: x.period, qty: x.qty,
        comment: x.comment.trim(), client: x.client.trim(), by: e.actor, at: e.occurredAt, simulated: !!x.simulated, status: 'pending',
      });
    } else if (e.type === 'DEMAND_CLIENT_PROPOSAL_DECIDED') {
      const x = e as Ev<'DEMAND_CLIENT_PROPOSAL_DECIDED'>;
      const p = st.proposals.get(x.proposalId);
      if (!p || p.status !== 'pending') continue; // decided once
      if (x.decision !== 'accepted' && x.decision !== 'declined') continue;
      p.status = x.decision;
      p.decidedBy = e.actor;
      p.decidedAt = e.occurredAt;
      if (text(x.note, 400)) p.decisionNote = x.note.trim();
    } else if (e.type === 'DEMAND_PLAN_FINALISED') {
      const x = e as Ev<'DEMAND_PLAN_FINALISED'>;
      if (!okGrain(x.grain) || !Array.isArray(x.lines)) continue;
      const fk = `${x.cycle}|${x.grain}`;
      const prev = st.finals.get(fk);
      if (prev?.complete && prev.runId !== x.runId) continue; // the first complete final stands
      const f: Final = prev && prev.runId === x.runId ? prev : { cycle: x.cycle, grain: x.grain, runId: x.runId, asOf: x.asOf, at: e.occurredAt, by: e.actor, lines: [], complete: false };
      const parts = finalParts.get(fk + x.runId) ?? new Set();
      if (!parts.has(x.part)) f.lines.push(...x.lines.filter((l) => l && l.key && l.period && Number.isFinite(l.final)));
      parts.add(x.part);
      finalParts.set(fk + x.runId, parts);
      f.complete = parts.size >= (x.parts || 1);
      st.finals.set(fk, f);
    }
  }
  return st;
}

// ---------- history and series ----------
export interface OrderLike {
  status: string;
  clientId: string;
  origin: string;
  requiredAt: number;
  lines: { sku: string; qty: number }[];
}
/** Order lines as sales rows: not cancelled, required before `until`. */
export function orderRows(orders: Iterable<OrderLike>, until: number): SalesRow[] {
  const out: SalesRow[] = [];
  for (const o of orders) {
    if (o.status === 'Cancelled' || !(o.requiredAt < until)) continue;
    for (const l of o.lines ?? []) if (l.sku && l.qty > 0) out.push({ sku: l.sku, customer: o.clientId, site: o.origin, date: iso(o.requiredAt), qty: l.qty });
  }
  return out;
}
export interface SeriesHistory {
  key: string;
  sku: string;
  customer: string;
  site: string;
  source: 'imported' | 'orders';
  /** periods from the first sale to the one before the as-of */
  periods: string[];
  y: number[];
}
export interface History {
  grain: Grain;
  /** the first period not yet closed: forecasts start here */
  asOf: string | null;
  cycle: string | null;
  series: SeriesHistory[];
  /** actual quantity per series and closed period: `${key}|${period}` */
  actual: Map<string, number>;
}
/** Every series at a grain, up to the as-of. Order lines only for series with no imported history, when asked. */
export function buildHistory(st: DemandState, grain: Grain, now: number, orders?: Iterable<OrderLike>): History {
  const current = periodOf(now, grain);
  let last = '';
  for (const r of st.rows.values()) if (r.date > last) last = r.date;
  const imported = new Set([...st.rows.values()].map((r) => seriesKey(r.sku, r.customer, r.site)));
  const extra = orders ? orderRows(orders, last ? Math.min(now, periodStart(addPeriods(periodOf(last, grain), grain, 1), grain)) : now).filter((r) => !imported.has(seriesKey(r.sku, r.customer, r.site))) : [];
  if (!last) for (const r of extra) if (r.date > last) last = r.date;
  if (!last) return { grain, asOf: null, cycle: null, series: [], actual: new Map() };
  let asOf = addPeriods(periodOf(last, grain), grain, 1);
  if (asOf > current) asOf = current;
  const by = new Map<string, { source: SeriesHistory['source']; q: Map<string, number> }>();
  const add = (r: SalesRow, source: SeriesHistory['source']) => {
    const p = periodOf(r.date, grain);
    if (p >= asOf) return;
    const k = seriesKey(r.sku, r.customer, r.site);
    const s = by.get(k) ?? by.set(k, { source, q: new Map() }).get(k)!;
    s.q.set(p, (s.q.get(p) ?? 0) + r.qty);
  };
  for (const r of st.rows.values()) add(r, 'imported');
  for (const r of extra) add(r, 'orders');
  const actual = new Map<string, number>();
  const series: SeriesHistory[] = [];
  for (const [key, s] of [...by.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const first = [...s.q.keys()].sort()[0];
    const periods: string[] = [];
    for (let p = first; p < asOf; p = addPeriods(p, grain, 1)) periods.push(p);
    const y = periods.map((p) => s.q.get(p) ?? 0);
    periods.forEach((p, i) => actual.set(`${key}|${p}`, y[i]));
    series.push({ key, ...splitKey(key), source: s.source, periods, y });
  }
  return { grain, asOf, cycle: cycleOf(asOf, grain), series, actual };
}

// ---------- recording a run ----------
/** A run's events from the worker's answer, 150 series to an event. */
export function runEvents(h: History, results: { key: string; fc: SeriesForecast | null }[], simulated: boolean, at: number): { event: Extract<DemandEvent, { type: 'DEMAND_FORECAST_RUN' }>; key: string }[] {
  if (!h.asOf || !h.cycle) return [];
  const runId = `dr_${hash(`${h.cycle}|${h.grain}|${h.asOf}|${at}`)}`;
  const series: RunSeries[] = [];
  const tooShort: string[] = [];
  for (const r of results) {
    if (!r.fc) {
      tooShort.push(r.key);
      continue;
    }
    series.push({ key: r.key, method: r.fc.method, form: r.fc.form, scores: r.fc.scores.map((s) => ({ method: s.method, mae: round(s.mae) })), ahead: r.fc.ahead.map((a) => [addPeriods(h.asOf!, h.grain, a.h - 1), round(a.mid), round(a.lo), round(a.hi)]) });
  }
  const parts = Math.max(1, Math.ceil(series.length / 150));
  return Array.from({ length: parts }, (_, i) => ({
    event: { type: 'DEMAND_FORECAST_RUN' as const, runId, cycle: h.cycle!, grain: h.grain, asOf: h.asOf!, part: i, parts, series: series.slice(i * 150, (i + 1) * 150), tooShort: i === 0 ? tooShort.slice(0, 2000) : [], ...(simulated ? { simulated: true } : {}) },
    key: `${runId}:${i}`,
  }));
}
const round = (v: number) => Math.round(v * 100) / 100;

// ---------- the consensus plan ----------
export interface PlanLine {
  key: string;
  sku: string;
  customer: string;
  site: string;
  period: string;
  method: Method;
  stat: number;
  lo: number;
  hi: number;
  final: number;
  /** the range moved with the override */
  finalLo: number;
  finalHi: number;
  override?: { by: string; reason: string; team: OverrideTeam; sourceClient?: string };
}
export interface Plan {
  cycle: string;
  grain: Grain;
  asOf: string;
  runId: string;
  status: 'draft' | 'final';
  finalisedBy?: string;
  finalisedAt?: number;
  simulated: boolean;
  lines: PlanLine[];
}
/** The latest complete run for a cycle and grain (or the latest cycle when none is named). */
export function latestRun(st: DemandState, grain: Grain, cycle?: string): Run | null {
  let best: Run | null = null;
  for (const r of st.runs.values()) if (r.grain === grain && r.complete && (!cycle || r.cycle === cycle) && (!best || r.cycle > best.cycle || (r.cycle === best.cycle && r.at > best.at))) best = r;
  return best;
}
/** The consensus plan for a cycle and grain: the final record once finalised, else the latest run with overrides. */
export function planFor(st: DemandState, grain: Grain, cycle?: string): Plan | null {
  const c = cycle ?? latestRun(st, grain)?.cycle ?? [...st.finals.values()].filter((f) => f.grain === grain && f.complete).map((f) => f.cycle).sort().at(-1);
  if (!c) return null;
  const fin = st.finals.get(`${c}|${grain}`);
  const methodOf = (run: Run | undefined, key: string) => run?.series.get(key)?.method ?? 'average';
  if (fin?.complete) {
    const run = st.runs.get(fin.runId);
    return {
      cycle: c, grain, asOf: fin.asOf, runId: fin.runId, status: 'final', finalisedBy: fin.by, finalisedAt: fin.at, simulated: !!run?.simulated,
      lines: fin.lines.map((l) => ({ ...l, ...splitKey(l.key), method: methodOf(run, l.key), ...moved(l.stat, l.lo, l.hi, l.final) })),
    };
  }
  const run = latestRun(st, grain, c);
  if (!run) return null;
  const lines: PlanLine[] = [];
  for (const s of run.series.values())
    for (const [period, mid, lo, hi] of s.ahead) {
      const o = st.overrides.get(ovKey(c, grain, s.key, period));
      const final = o ? o.qty : mid;
      lines.push({ key: s.key, ...splitKey(s.key), period, method: s.method, stat: mid, lo, hi, final, ...moved(mid, lo, hi, final), ...(o ? { override: { by: o.by, reason: o.reason, team: o.team, ...(o.sourceClient ? { sourceClient: o.sourceClient } : {}) } } : {}) });
    }
  return { cycle: c, grain, asOf: run.asOf, runId: run.runId, status: 'draft', simulated: run.simulated, lines };
}
const moved = (stat: number, lo: number, hi: number, final: number) => ({ finalLo: Math.max(0, lo + final - stat), finalHi: Math.max(0, hi + final - stat) });
/** One PlanLine per series and period: what parts 2 to 5 read. */
export const planLines = (st: DemandState, grain: Grain, cycle?: string): PlanLine[] => planFor(st, grain, cycle)?.lines ?? [];

export function overrideErrors(o: { qty: number; reason: string; team: string }): string[] {
  const e: string[] = [];
  if (!(Number.isFinite(o.qty) && o.qty >= 0 && o.qty <= 1e9)) e.push('The new figure must be zero or more.');
  if (!text(o.reason, 400)) e.push('Say why: a reason is required.');
  if (!OVERRIDE_TEAMS.includes(o.team as OverrideTeam)) e.push('Say which team the figure comes from.');
  return e;
}
// ---------- client forecast proposals (#733) ----------
/** A client's comment on its own forecast: the series must be that client's, so a proposal can never name another client's series. */
export function proposalErrors(p: { cycle?: string; grain?: string; key?: string; period?: string; qty?: number; comment?: string; client?: string }): string[] {
  const e: string[] = [];
  if (!text(p.cycle, 20) || !okGrain(p.grain) || !text(p.period, 20)) e.push('Say which plan and period the comment is on.');
  if (!text(p.client, 120)) e.push('Say which client the comment comes from.');
  if (!p.key || splitKey(p.key).customer !== p.client?.trim()) e.push('The series is not this client’s own.');
  if (!(typeof p.qty === 'number' && Number.isFinite(p.qty) && p.qty >= 0 && p.qty <= 1e9)) e.push('The proposed figure must be zero or more.');
  if (!text(p.comment, 400)) e.push('The client’s comment is required.');
  return e;
}
/** Proposals waiting on a planner, oldest first, optionally for one cycle and grain. */
export const pendingProposals = (st: DemandState, cycle?: string, grain?: Grain): ClientProposal[] =>
  [...st.proposals.values()].filter((p) => p.status === 'pending' && (!cycle || p.cycle === cycle) && (!grain || p.grain === grain)).sort((a, b) => a.at - b.at);
/**
 * The events that decide a proposal. Accepting also writes the override, with the client named as its source;
 * a final plan cannot be changed, so an acceptance into one is refused (declining a stale proposal still works).
 */
export function decideProposal(
  st: DemandState,
  proposalId: string,
  decision: 'accepted' | 'declined',
  note: string,
): { ok: true; events: { event: Extract<DemandEvent, { type: 'DEMAND_OVERRIDE_SET' | 'DEMAND_CLIENT_PROPOSAL_DECIDED' }>; key: string }[] } | { ok: false; reason: string } {
  const p = st.proposals.get(proposalId);
  if (!p) return { ok: false, reason: 'That proposal is not on record.' };
  if (p.status !== 'pending') return { ok: false, reason: `That proposal was already ${p.status}.` };
  const decided = { event: { type: 'DEMAND_CLIENT_PROPOSAL_DECIDED' as const, proposalId, decision, note: note.trim().slice(0, 400) }, key: `cpd:${proposalId}` };
  if (decision === 'declined') return { ok: true, events: [decided] };
  if (st.finals.get(`${p.cycle}|${p.grain}`)?.complete) return { ok: false, reason: 'That plan is final; the proposal can only be declined, or taken into the next cycle.' };
  const reason = `customer forecast: ${p.comment}`.slice(0, 400);
  return {
    ok: true,
    events: [
      { event: { type: 'DEMAND_OVERRIDE_SET' as const, cycle: p.cycle, grain: p.grain, key: p.key, period: p.period, qty: p.qty, reason, team: 'client' as const, sourceClient: p.client }, key: `ov:${p.cycle}:${p.grain}:${p.key}:${p.period}:${proposalId}` },
      decided,
    ],
  };
}
/** One client's consensus lines with their ranges: the client-safe view for a portal. No other client's lines, no costs. */
export interface ClientForecastLine {
  key: string;
  sku: string;
  site: string;
  period: string;
  final: number;
  finalLo: number;
  finalHi: number;
  status: Plan['status'];
}
export function clientForecastLines(st: DemandState, grain: Grain, client: string, cycle?: string): ClientForecastLine[] {
  const plan = planFor(st, grain, cycle);
  if (!plan) return [];
  return plan.lines
    .filter((l) => l.customer === client)
    .map((l) => ({ key: l.key, sku: l.sku, site: l.site, period: l.period, final: l.final, finalLo: l.finalLo, finalHi: l.finalHi, status: plan.status }));
}

// ---------- the client portal (#1043) ----------
/** One shared line: the consensus figure and its range, nothing else (no statistical figure, no override reason, no cost). */
export interface SharedForecastLine {
  key: string;
  sku: string;
  site: string;
  period: string;
  final: number;
  finalLo: number;
  finalHi: number;
}
export const SHARE_MAX_LINES = 400;
/**
 * The event that shares one client's consensus lines with its portal: a person shares it (rule 4), and a simulated
 * plan is never shared (rule 8). The lines are `clientForecastLines`, so no other client's series can be in it.
 */
export function shareForecastEvent(st: DemandState, grain: Grain, client: string, cycle?: string): { ok: true; event: Extract<DemandEvent, { type: 'DEMAND_FORECAST_SHARED' }>; key: string } | { ok: false; reason: string } {
  const plan = planFor(st, grain, cycle);
  if (!plan) return { ok: false, reason: 'There is no plan to share yet.' };
  if (plan.simulated) return { ok: false, reason: 'A plan made from practice history is not shared with a client.' };
  const lines = clientForecastLines(st, grain, client, plan.cycle).map(({ key, sku, site, period, final, finalLo, finalHi }) => ({ key, sku, site, period, final, finalLo, finalHi }));
  if (!lines.length) return { ok: false, reason: 'This client has no series in the plan.' };
  if (lines.length > SHARE_MAX_LINES) return { ok: false, reason: `This client has ${lines.length} lines in the plan; at most ${SHARE_MAX_LINES} can be shared at once.` };
  const event = { type: 'DEMAND_FORECAST_SHARED' as const, client, cycle: plan.cycle, grain, status: plan.status, lines };
  return { ok: true, event, key: `share:${client}:${plan.cycle}:${grain}:${hash(JSON.stringify(event))}` };
}
export interface PortalProposal {
  proposalId: string;
  key: string;
  period: string;
  qty: number;
  comment: string;
  at: number;
  status: 'pending' | 'accepted' | 'declined';
}
export interface PortalForecast {
  client: string;
  cycle: string;
  grain: Grain;
  status: 'draft' | 'final';
  sharedAt: number;
  lines: SharedForecastLine[];
  /** this client's proposals on this cycle and grain, newest first */
  proposals: PortalProposal[];
}
/** The queues the portal forecast lines filter by (#1986): the same proposal status each line already states.
 *  Waiting, decided and no proposal partition the lines; a line with a proposal still waiting is in the
 *  waiting queue even when an earlier proposal on it was decided, and a line with no proposal is in neither. */
export type PortalLineQueue = 'waiting' | 'decided' | 'noProposal' | 'all';
export function filterPortalLines<T extends { key: string; period: string }>(lines: T[], proposals: readonly { key: string; period: string; status: PortalProposal['status'] }[], queue: PortalLineQueue): T[] {
  if (queue === 'all') return lines;
  const on = (l: T) => proposals.filter((p) => p.key === l.key && p.period === l.period);
  if (queue === 'waiting') return lines.filter((l) => on(l).some((p) => p.status === 'pending'));
  if (queue === 'decided') return lines.filter((l) => on(l).length > 0 && !on(l).some((p) => p.status === 'pending'));
  return lines.filter((l) => on(l).length === 0);
}
/**
 * What the portal shows from the client's copy (`client_events`): the newest shared forecast for this client and its
 * own proposals with their decisions. Anything naming another client, or a line of another client's series, is left out
 * whatever the caller passes.
 */
export function portalForecast(events: readonly KernelEvent[], client: string): PortalForecast | null {
  let latest: { e: KernelEvent; x: Ev<'DEMAND_FORECAST_SHARED'> } | null = null;
  const props = new Map<string, PortalProposal & { cycle: string; grain: Grain }>();
  const decided = new Map<string, 'accepted' | 'declined'>();
  for (const e of events) {
    if (e.ws !== 'live') continue;
    if (e.type === 'DEMAND_FORECAST_SHARED') {
      const x = e as Ev<'DEMAND_FORECAST_SHARED'>;
      if (x.client !== client || !okGrain(x.grain) || !Array.isArray(x.lines)) continue;
      if (!latest || e.recordedAt >= latest.e.recordedAt) latest = { e, x };
    } else if (e.type === 'DEMAND_CLIENT_PROPOSAL_SET') {
      const x = e as Ev<'DEMAND_CLIENT_PROPOSAL_SET'>;
      if (x.client !== client || props.has(x.proposalId) || proposalErrors(x).length) continue;
      props.set(x.proposalId, { proposalId: x.proposalId, cycle: x.cycle, grain: x.grain, key: x.key, period: x.period, qty: x.qty, comment: x.comment, at: e.recordedAt, status: 'pending' });
    } else if (e.type === 'DEMAND_CLIENT_PROPOSAL_DECIDED') {
      const x = e as Ev<'DEMAND_CLIENT_PROPOSAL_DECIDED'>;
      if (!decided.has(x.proposalId) && (x.decision === 'accepted' || x.decision === 'declined')) decided.set(x.proposalId, x.decision);
    }
  }
  if (!latest) return null;
  const { x } = latest;
  return {
    client,
    cycle: x.cycle,
    grain: x.grain,
    status: x.status === 'final' ? 'final' : 'draft',
    sharedAt: latest.e.recordedAt,
    lines: x.lines.filter((l) => splitKey(l.key).customer === client).sort((a, b) => a.key.localeCompare(b.key) || a.period.localeCompare(b.period)),
    proposals: [...props.values()]
      .filter((p) => p.cycle === x.cycle && p.grain === x.grain)
      .map(({ cycle: _c, grain: _g, ...p }): PortalProposal => ({ ...p, status: decided.get(p.proposalId) ?? 'pending' }))
      .sort((a, b) => b.at - a.at),
  };
}

/** The events that finalise a draft plan, 400 lines to an event. Null when it is already final. */
export function finaliseEvents(plan: Plan): { event: Extract<DemandEvent, { type: 'DEMAND_PLAN_FINALISED' }>; key: string }[] | null {
  if (plan.status === 'final') return null;
  const lines: FinalLine[] = plan.lines.map((l) => ({ key: l.key, period: l.period, stat: l.stat, lo: l.lo, hi: l.hi, final: l.final, ...(l.override ? { override: l.override } : {}) }));
  const parts = Math.max(1, Math.ceil(lines.length / 400));
  return Array.from({ length: parts }, (_, i) => ({
    event: { type: 'DEMAND_PLAN_FINALISED' as const, cycle: plan.cycle, grain: plan.grain, runId: plan.runId, asOf: plan.asOf, part: i, parts, lines: lines.slice(i * 400, (i + 1) * 400), ...(plan.simulated ? { simulated: true } : {}) },
    key: `${plan.cycle}:${plan.grain}:${plan.runId}:${i}`,
  }));
}

// ---------- accuracy ----------
/** Each closed period of each series against the last plan finalised for it before or at its start. */
export function accuracyPairs(st: DemandState, h: History): DemandPair[] {
  if (!h.asOf) return [];
  const best = new Map<string, { asOf: string; line: FinalLine }>();
  for (const f of st.finals.values()) {
    if (f.grain !== h.grain || !f.complete) continue;
    for (const l of f.lines) {
      if (l.period >= h.asOf || f.asOf > l.period) continue;
      const k = `${l.key}|${l.period}`;
      const b = best.get(k);
      if (!b || f.asOf > b.asOf) best.set(k, { asOf: f.asOf, line: l });
    }
  }
  const out: DemandPair[] = [];
  for (const [k, { line }] of best) {
    const actual = h.actual.get(k) ?? 0;
    out.push({ key: line.key, sku: splitKey(line.key).sku, period: line.period, planner: line.override?.by, actual, stat: line.stat, final: line.final });
  }
  return out.sort((a, b) => a.key.localeCompare(b.key) || a.period.localeCompare(b.period));
}
/** Accuracy for all pairs and by SKU or by planner (only periods a planner overrode count for them). */
export function accuracyBy(pairs: DemandPair[], by: 'sku' | 'planner'): { group: string; acc: DemandAccuracy }[] {
  const g = new Map<string, DemandPair[]>();
  for (const p of pairs) {
    const k = by === 'sku' ? p.sku : p.planner;
    if (!k) continue;
    (g.get(k) ?? g.set(k, []).get(k)!).push(p);
  }
  return [...g.entries()].map(([group, ps]) => ({ group, acc: demandAccuracy(ps) })).sort((a, b) => b.acc.actual - a.acc.actual);
}

// ---------- feeds: the labour plan and the lane volume forecast ----------
export interface SiteIndex {
  /** next week's consensus at the site against its average week over the last 8 closed weeks */
  mid: number;
  lo: number;
  hi: number;
  series: number;
  cycle: string;
  grain: Grain;
  status: Plan['status'];
  simulated: boolean;
}
/**
 * The consensus plan's volume at a site for the week holding `weekStartMs`, against the site's average week over
 * the 8 weeks before the plan's as-of. A month plan counts a week as 7 of the month's days. Ranges are added
 * series by series, which is wide on purpose. Null when the plan does not cover that week at the site.
 */
export function siteIndex(st: DemandState, site: string, weekStartMs: number, now: number): SiteIndex | null {
  for (const grain of ['week', 'month'] as Grain[]) {
    const plan = planFor(st, grain);
    if (!plan) continue;
    const p = periodOf(weekStartMs, grain);
    const lines = plan.lines.filter((l) => l.site === site && l.period === p);
    if (!lines.length) continue;
    const f = grain === 'week' ? 1 : 7 / periodDays(p, 'month');
    const wh = buildHistory(st, 'week', now);
    const asOfW = wh.asOf;
    if (!asOfW) return null;
    let base = 0;
    const keys = new Set(lines.map((l) => l.key));
    for (const s of wh.series) {
      if (!keys.has(s.key)) continue;
      base += s.y.slice(-8).reduce((a, b) => a + b, 0) / 8;
    }
    if (base <= 0) continue;
    const sum = (g: (l: PlanLine) => number) => lines.reduce((a, l) => a + g(l), 0) * f;
    return { mid: sum((l) => l.final) / base, lo: sum((l) => l.finalLo) / base, hi: sum((l) => l.finalHi) / base, series: keys.size, cycle: plan.cycle, grain, status: plan.status, simulated: plan.simulated };
  }
  return null;
}
export const planSource = (x: Pick<SiteIndex, 'cycle' | 'grain' | 'status' | 'simulated'>) =>
  `the ${x.status === 'final' ? 'final' : 'draft'} consensus demand plan for ${x.cycle} (${x.grain === 'week' ? 'weekly' : 'monthly'}${x.simulated ? ', simulated' : ''})`;

// ---------- practice history (sandbox only) ----------
/** The practice series: SKU, customer (a sales channel), site, and the shape of its demand. */
export const PRACTICE_SERIES: { sku: string; customer: string; site: string; base: number; trend: number; season: number; peak: number; intermittent?: number; noise: number }[] = [
  { sku: 'KES-AC-15', customer: 'Modern trade', site: 'BHW', base: 220, trend: 0.004, season: 0.6, peak: 16, noise: 0.12 },
  { sku: 'KES-AC-15', customer: 'E-commerce', site: 'GGN', base: 160, trend: 0.008, season: 0.7, peak: 17, noise: 0.15 },
  { sku: 'KES-RF-340', customer: 'Modern trade', site: 'BHW', base: 140, trend: 0.002, season: 0.25, peak: 18, noise: 0.1 },
  { sku: 'KES-RF-340', customer: 'Distributors', site: 'BLR', base: 90, trend: 0, season: 0.2, peak: 19, noise: 0.12 },
  { sku: 'KES-WM-7', customer: 'E-commerce', site: 'GGN', base: 120, trend: 0.006, season: 0.3, peak: 42, noise: 0.12 },
  { sku: 'KES-WM-7', customer: 'Distributors', site: 'BHW', base: 80, trend: -0.002, season: 0.3, peak: 42, noise: 0.14 },
  { sku: 'KES-MW-25', customer: 'E-commerce', site: 'BLR', base: 70, trend: 0.01, season: 0.15, peak: 44, noise: 0.15 },
  { sku: 'NWA-JKT-L', customer: 'Modern trade', site: 'GGN', base: 300, trend: 0.003, season: 0.9, peak: 48, noise: 0.15 },
  { sku: 'NWA-TEE-M', customer: 'E-commerce', site: 'BHW', base: 520, trend: 0.005, season: 0.35, peak: 14, noise: 0.1 },
  { sku: 'NWA-DNM-32', customer: 'Modern trade', site: 'BLR', base: 260, trend: 0.001, season: 0.2, peak: 41, noise: 0.12 },
  { sku: 'AUR-TAB-500', customer: 'Distributors', site: 'BHW', base: 400, trend: 0.002, season: 0.05, peak: 30, noise: 0.06 },
  { sku: 'AUR-INJ-10', customer: 'Hospitals', site: 'GGN', base: 150, trend: 0.004, season: 0.15, peak: 32, noise: 0.08 },
  { sku: 'AUR-API-22', customer: 'Hospitals', site: 'BLR', base: 6, trend: 0, season: 0, peak: 1, intermittent: 0.35, noise: 0.4 },
  { sku: 'VEL-BRK-01', customer: 'Service centres', site: 'GGN', base: 180, trend: 0.007, season: 0.1, peak: 40, noise: 0.1 },
  { sku: 'VEL-ALT-12', customer: 'Service centres', site: 'BLR', base: 60, trend: 0.009, season: 0.05, peak: 1, noise: 0.12 },
  { sku: 'VEL-CLU-06', customer: 'Distributors', site: 'BHW', base: 9, trend: 0, season: 0, peak: 1, intermittent: 0.3, noise: 0.5 },
  { sku: 'VEL-CLU-06', customer: 'Service centres', site: 'GGN', base: 5, trend: 0, season: 0, peak: 1, intermittent: 0.2, noise: 0.5 },
];
export const PRACTICE_WEEKS = 104;
const practiceQty = (s: (typeof PRACTICE_SERIES)[number], i: number, week: number) => {
  const r = rng(Number.parseInt(hash(`${s.sku}|${s.customer}|${s.site}|${week}`).slice(0, 8), 36) % 2 ** 31);
  const wk = ((new Date(week).getUTCMonth() * 52) / 12 + new Date(week).getUTCDate() / 7) % 52;
  const seas = 1 + s.season * Math.cos((2 * Math.PI * (wk - s.peak)) / 52);
  const level = s.base * (1 + s.trend * i) * seas;
  if (s.intermittent != null && r() > s.intermittent) return 0;
  const noisy = level * (1 + s.noise * (r() + r() + r() - 1.5) * 1.4);
  return Math.max(0, Math.round(noisy));
};
/**
 * Practice sales history for the sandbox: PRACTICE_WEEKS weeks of rows per practice series, dated on Mondays,
 * ending before the start of the month before `now`'s, so one month is left to close as practice. Refused when the
 * workspace cannot simulate.
 */
export function practiceSales(o: { canSimulate: boolean; now: number }): { ok: true; rows: SalesRow[] } | { ok: false; reason: string } {
  if (!o.canSimulate) return { ok: false, reason: 'Practice sales history is for the sandbox only.' };
  const end = periodStart(addPeriods(periodOf(o.now, 'month'), 'month', -1), 'month');
  const lastWeek = weekOf(end - 1) < end ? weekOf(end - 1) : weekOf(end - 1) - W;
  const rows: SalesRow[] = [];
  for (let i = 0; i < PRACTICE_WEEKS; i++) {
    const week = lastWeek - (PRACTICE_WEEKS - 1 - i) * W;
    for (const s of PRACTICE_SERIES) rows.push({ sku: s.sku, customer: s.customer, site: s.site, date: iso(week), qty: practiceQty(s, i, week) });
  }
  return { ok: true, rows };
}
/** The next month of practice sales after the history's as-of: the month closes. Refused past the current month. */
export function practiceMonth(o: { canSimulate: boolean; now: number; st: DemandState }): { ok: true; rows: SalesRow[]; month: string } | { ok: false; reason: string } {
  if (!o.canSimulate) return { ok: false, reason: 'Practice sales history is for the sandbox only.' };
  const h = buildHistory(o.st, 'month', o.now);
  if (!h.asOf) return { ok: false, reason: 'Add practice sales history first.' };
  if (h.asOf >= periodOf(o.now, 'month')) return { ok: false, reason: 'The practice history has reached this month: there is no closed month left to add.' };
  const from = periodStart(h.asOf, 'month');
  const to = periodStart(addPeriods(h.asOf, 'month', 1), 'month');
  const first = weekOf(Math.min(...[...o.st.rows.values()].map((r) => dayMs(r.date))));
  const rows: SalesRow[] = [];
  for (let week = weekOf(from) < from ? weekOf(from) + W : weekOf(from); week < to; week += W) {
    const i = Math.round((week - first) / W);
    for (const s of PRACTICE_SERIES) rows.push({ sku: s.sku, customer: s.customer, site: s.site, date: iso(week), qty: practiceQty(s, i, week) });
  }
  return { ok: true, rows, month: h.asOf };
}
export const methodLabel = (m: Method) => METHOD_LABEL[m];
export const horizonOf = (g: Grain) => HORIZON[g];
