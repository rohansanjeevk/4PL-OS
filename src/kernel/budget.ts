// Freight budget against actual (#496): a budget per month for the book, a client (a shipper's plant), a lane or a
// mode, typed in or imported from a sheet and kept as events; set against three figures that are never added together:
//
//   actual     approved carrier invoices matched to legs delivered in the month (measured)
//   accrued    the contract cost of started legs, delivered or due in the month, not yet on an approved invoice (an estimate: the
//              rate card's price, not a bill)
//   forecast   the months left in the financial year at the run rate of the contract cost of delivered legs over the
//              last three complete months, with a range from the 10th to the 90th percentile of the last six months
//              (an estimate, and says so)
//
// The variance of actual against budget is split into volume, rate and mix over the budget's lanes:
//   volume  (actual shipments − budget shipments) × the budget's average cost per shipment
//   mix     Σ actual shipments on a lane × its budget cost per shipment − actual shipments × the budget average
//   rate    Σ actual shipments on a lane × (actual − budget cost per shipment on that lane)
// so that volume + mix + rate is exactly actual − budget. A lane with actual shipments and no budget is costed at the
// budget average; a month with no approved invoices has no variance yet (its accruals sit beside it).
// Definitions are in metrics.ts (`freightActual`, `freightAccrued`, `freightForecast`, `budgetVariance`).
// Pure: no React, no storage.
import type { AccrualRow } from './audit';
import type { ShipmentState } from './types';
import { toRecords } from './sheets';
import type { FamilyId } from './eventfamily';

export type BudgetScope = 'book' | 'client' | 'lane' | 'mode';
export const SCOPES: BudgetScope[] = ['book', 'client', 'lane', 'mode'];
export interface BudgetLine {
  month: string; // YYYY-MM
  scope: BudgetScope;
  /** '' for the book; a client id; a lane 'FROM>TO'; a mode */
  key: string;
  inr: number;
  /** budgeted shipments, for the volume, rate and mix split */
  shipments?: number;
}
export type BudgetEvent = { type: 'FREIGHT_BUDGET_SET'; lines: BudgetLine[]; label: string };

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
export const lineKey = (l: Pick<BudgetLine, 'month' | 'scope' | 'key'>) => `${l.month}|${l.scope}|${l.key}`;

export function budgetErrors(l: BudgetLine): string[] {
  const e: string[] = [];
  if (!MONTH.test(l.month)) e.push(`month "${l.month}" is not YYYY-MM`);
  if (!SCOPES.includes(l.scope)) e.push(`scope "${l.scope}" is not book, client, lane or mode`);
  if (l.scope === 'book' ? l.key !== '' : !l.key) e.push(l.scope === 'book' ? 'the book takes no key' : `a ${l.scope} budget needs its ${l.scope}`);
  if (l.scope === 'lane' && !/^[^>]+>[^>]+$/.test(l.key)) e.push(`lane "${l.key}" is not FROM>TO`);
  if (!(Number.isFinite(l.inr) && l.inr >= 0 && l.inr <= 1e12)) e.push('the budget is not an amount in rupees');
  if (l.shipments != null && !(Number.isInteger(l.shipments) && l.shipments >= 0)) e.push('shipments is not a whole number');
  return e;
}

/** Budget lines in force: a later line for the same month, scope and key replaces the earlier one. */
export function projectBudget(events: Iterable<{ type: string }>): Map<string, BudgetLine & { by: string; at: number }> {
  const out = new Map<string, BudgetLine & { by: string; at: number }>();
  for (const e of events) {
    if (e.type !== 'FREIGHT_BUDGET_SET') continue;
    const ev = e as unknown as BudgetEvent & { actor: string; recordedAt: number };
    for (const l of ev.lines ?? []) if (!budgetErrors(l).length) out.set(lineKey(l), { ...l, by: ev.actor, at: ev.recordedAt });
  }
  return out;
}

/** A sheet with columns Month, Scope, Key, Budget (INR) and optionally Shipments, one line per row. */
export function readBudget(rows: string[][]): { lines: BudgetLine[]; errors: { row: number; msg: string }[] } {
  const { records } = toRecords(rows);
  const col = (r: Record<string, string>, ...names: string[]) => {
    const k = Object.keys(r).find((h) => names.some((n) => h.toLowerCase().replace(/[^a-z]/g, '') === n));
    return k ? r[k] : '';
  };
  const lines: BudgetLine[] = [];
  const errors: { row: number; msg: string }[] = [];
  for (const { row, r } of records) {
    const m = col(r, 'month').trim();
    const month = /^\d{4}-\d{1,2}$/.test(m) ? `${m.slice(0, 4)}-${m.slice(5).padStart(2, '0')}` : m;
    const scope = (col(r, 'scope').trim().toLowerCase() || 'book') as BudgetScope;
    const key = scope === 'book' ? '' : col(r, 'key', 'client', 'lane', 'mode', 'name').trim();
    const inr = Number(col(r, 'budgetinr', 'budget', 'amount', 'inr').replace(/[₹,\s]/g, ''));
    const sh = col(r, 'shipments').replace(/[,\s]/g, '');
    const l: BudgetLine = { month, scope, key, inr, ...(sh ? { shipments: Number(sh) } : {}) };
    const e = budgetErrors(l);
    if (e.length) errors.push(...e.map((msg) => ({ row, msg })));
    else lines.push(l);
  }
  return { lines, errors };
}

// ---------- actuals ----------
export interface ScopeFilter {
  scope: BudgetScope;
  key: string;
}
const laneOf = (s: ShipmentState) => `${s.plan.origin}>${s.plan.destination}`;
export const inScope = (s: ShipmentState, f: ScopeFilter) =>
  f.scope === 'book' ? true : f.scope === 'client' ? s.plan.clientId === f.key : f.scope === 'lane' ? laneOf(s) === f.key : s.plan.legs.some((l) => l.mode === f.key);

export interface MonthFigures {
  month: string;
  /** measured: approved invoices on legs delivered in the month */
  actualInr: number;
  /** estimate: contract cost of delivered legs not yet on an approved invoice */
  accruedInr: number;
  /** estimate: contract cost of every delivered leg, invoiced or not (the forecast's run rate) */
  expectedInr: number;
  /** shipments with a delivered leg in the month, and those fully on approved invoices */
  shipments: number;
  invoicedShipments: number;
  /** per lane: shipments fully invoiced and their approved cost, for the variance split */
  lanes: Map<string, { shipments: number; inr: number }>;
}

/** Figures per month for one scope, from the accrual rows (one per delivered leg with a contract). */
export function monthFigures(rows: readonly AccrualRow[], ships: Map<string, ShipmentState>, f: ScopeFilter): Map<string, MonthFigures> {
  const out = new Map<string, MonthFigures>();
  const legs = new Map<string, AccrualRow[]>(); // shipment|month -> its legs
  for (const r of rows) {
    const s = ships.get(r.shipmentId);
    if (!s || !inScope(s, f)) continue;
    if (f.scope === 'mode' && s.plan.legs.find((l) => l.seq === r.legSeq)?.mode !== f.key) continue;
    const m = out.get(r.month) ?? { month: r.month, actualInr: 0, accruedInr: 0, expectedInr: 0, shipments: 0, invoicedShipments: 0, lanes: new Map() };
    m.actualInr += r.invoicedInr;
    if (r.state === 'accrue') m.accruedInr += r.expectedInr;
    m.expectedInr += r.expectedInr;
    out.set(r.month, m);
    const k = `${r.shipmentId}|${r.month}`;
    legs.set(k, [...(legs.get(k) ?? []), r]);
  }
  for (const [k, ls] of legs) {
    const [sid, month] = k.split('|');
    const m = out.get(month)!;
    m.shipments++;
    if (ls.every((l) => l.state === 'invoiced')) {
      m.invoicedShipments++;
      const lane = laneOf(ships.get(sid)!);
      const x = m.lanes.get(lane) ?? { shipments: 0, inr: 0 };
      x.shipments++;
      x.inr += ls.reduce((a, l) => a + l.invoicedInr, 0);
      m.lanes.set(lane, x);
    }
  }
  return out;
}

/** The budget lines that make up a scope's budget for a month: its own lines, or failing those its lanes'. */
export function budgetFor(lines: Iterable<BudgetLine>, f: ScopeFilter, month: string, ships?: Map<string, ShipmentState>): { inr: number; shipments?: number; lanes: Map<string, { inr: number; shipments?: number }> } | null {
  const all = [...lines].filter((l) => l.month === month);
  const own = all.find((l) => l.scope === f.scope && l.key === f.key);
  const laneLines = all.filter((l) => l.scope === 'lane' && (f.scope === 'lane' ? l.key === f.key : f.scope === 'book' ? true : laneInScope(l.key, f, ships)));
  const lanes = new Map(laneLines.map((l) => [l.key, { inr: l.inr, ...(l.shipments != null ? { shipments: l.shipments } : {}) }]));
  if (own) return { inr: own.inr, ...(own.shipments != null ? { shipments: own.shipments } : {}), lanes };
  if (!laneLines.length) return null;
  const sh = laneLines.every((l) => l.shipments != null) ? laneLines.reduce((a, l) => a + (l.shipments ?? 0), 0) : undefined;
  return { inr: laneLines.reduce((a, l) => a + l.inr, 0), ...(sh != null ? { shipments: sh } : {}), lanes };
}
const laneInScope = (lane: string, f: ScopeFilter, ships?: Map<string, ShipmentState>) => {
  if (!ships) return false;
  for (const s of ships.values()) if (laneOf(s) === lane && inScope(s, f)) return true;
  return false;
};

// ---------- variance ----------
export interface Variance {
  total: number;
  volume: number;
  mix: number;
  rate: number;
  /** lanes by the size of their part in mix and rate, largest first */
  lanes: { lane: string; mix: number; rate: number }[];
  /** the split needs budgeted shipments; without them only the total is known */
  split: boolean;
}
/**
 * Actual against budget for one month, on fully invoiced shipments only. With budgeted shipments the total splits
 * into volume, mix and rate, which add up to the total exactly.
 */
export function variance(budget: { inr: number; shipments?: number; lanes: Map<string, { inr: number; shipments?: number }> }, actual: { inr: number; shipments: number; lanes: Map<string, { shipments: number; inr: number }> }): Variance {
  const total = actual.inr - budget.inr;
  if (!budget.shipments) return { total, volume: 0, mix: 0, rate: 0, lanes: [], split: false };
  const avg = budget.inr / budget.shipments;
  const volume = (actual.shipments - budget.shipments) * avg;
  const rateOf = (lane: string) => {
    const b = budget.lanes.get(lane);
    return b?.shipments ? b.inr / b.shipments : avg;
  };
  const lanes: { lane: string; mix: number; rate: number }[] = [];
  let mix = 0;
  let rate = 0;
  for (const [lane, a] of actual.lanes) {
    const br = rateOf(lane);
    const m = a.shipments * br - a.shipments * avg;
    const r = a.inr - a.shipments * br;
    mix += m;
    rate += r;
    lanes.push({ lane, mix: m, rate: r });
  }
  // actual cost on shipments not split by lane (none today) would sit in rate; keep the identity exact
  rate += actual.inr - [...actual.lanes.values()].reduce((s, a) => s + a.inr, 0);
  lanes.sort((x, y) => Math.abs(y.mix) + Math.abs(y.rate) - (Math.abs(x.mix) + Math.abs(x.rate)));
  return { total, volume, mix, rate, lanes, split: true };
}

/** The queues the Freight budget month list can be filtered to (#1936): needs
 *  attention is a month over budget on invoiced shipments, using the variance
 *  each row already states. A month with a budget but nothing invoiced yet is
 *  waiting, neither over nor under. Filtering changes only what is shown. */
export type BudgetMonthQueue = 'attention' | 'over' | 'under' | 'waiting' | 'no budget' | 'all';
export function filterBudgetMonths<T extends { budgetInr: number | null; varianceTotal: number | null }>(rows: readonly T[], queue: BudgetMonthQueue): T[] {
  if (queue === 'all') return [...rows];
  if (queue === 'attention' || queue === 'over') return rows.filter((x) => x.varianceTotal != null && x.varianceTotal > 0);
  if (queue === 'under') return rows.filter((x) => x.varianceTotal != null && x.varianceTotal <= 0);
  if (queue === 'waiting') return rows.filter((x) => x.budgetInr != null && x.varianceTotal == null);
  return rows.filter((x) => x.budgetInr == null);
}

// ---------- forecast ----------
/** The financial year (April to March) holding a month, as its twelve months. */
export function fyMonths(month: string): string[] {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5));
  const start = m >= 4 ? y : y - 1;
  return Array.from({ length: 12 }, (_, i) => {
    const mm = ((3 + i) % 12) + 1;
    return `${mm <= 3 ? start + 1 : start}-${String(mm).padStart(2, '0')}`;
  });
}
const q = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * p;
  return s[Math.floor(i)] + (s[Math.ceil(i)] - s[Math.floor(i)]) * (i - Math.floor(i));
};
/**
 * The months left in the financial year after `current`, at the run rate of the last three complete months' contract
 * cost, with the 10th to 90th percentile of the last six months as the range. Null with fewer than three months.
 */
export function forecastRest(figs: Map<string, MonthFigures>, current: string): { months: string[]; inr: number; lo: number; hi: number; basis: string[] } | null {
  const fy = fyMonths(current);
  const rest = fy.filter((m) => m > current);
  const past = [...figs.keys()].filter((m) => m < current).sort().slice(-6);
  if (past.length < 3) return null;
  const vals = past.map((m) => figs.get(m)!.expectedInr);
  const level = vals.slice(-3).reduce((a, b) => a + b, 0) / 3;
  return { months: rest, inr: level * rest.length, lo: q(vals, 0.1) * rest.length, hi: q(vals, 0.9) * rest.length, basis: past };
}

/** Security-pack family of each BudgetEvent (#487, per-module maps). */
export const BUDGET_EVENT_FAMILY: Record<BudgetEvent['type'], FamilyId> = {
  FREIGHT_BUDGET_SET: 'terms',
};
