// The Executive path's home (#800): the headline measures, the decisions waiting across processes, and one line per
// live process with its health. Pure: it reads figures, it defines none.
//
// - Every headline figure comes from kernel/metrics.ts: a shipment measure through its `calc`, with its change
//   against the period before called only by `change()`; money recovered through `recoveryRate`; demand accuracy
//   through `demandAccuracy`. Nothing here works a figure out a second way.
// - Measured and estimated figures sit side by side, labelled, and are never added.
// - Internal measures (cost, margin, recoveries) only for internal roles: a viewer may be someone outside the team.
// - Decisions waiting and process health are the Processes hub's own counts (kernel/processstatus.ts).
import { MEASURE, VERDICT_TEXT, change, demandAccuracy, recoveryRate, type Cell, type Change, type DemandPair, type Measure, type Row } from './metrics';
import type { InvoiceState } from './audit';
import type { ProcessDef } from './processes';
import type { Health, ProcessStatus } from './processstatus';
import type { Role } from './roles';
import type { TeamKind } from './paths';
import { measureShown } from './teamkind';

/** The headline shipment measures, in the order the page shows them. */
export const EXEC_MEASURES = ['onTime', 'delay', 'exceptions', 'costPerShipment', 'marginPct', 'intensity'] as const;
/** The window the headline reads, and the one before it that the change is called against. */
export const EXEC_WINDOW_D = 28;
/** Money recovered reads the same window as the Recoveries value view's default (3 months). */
export const RECOVERY_WINDOW_D = 90;

/** Revenue, cost, margin and recoveries are internal (rule 11): not for a viewer, who may be outside the team. */
export const seesInternal = (role: Role) => role !== 'viewer';

export interface HeadlineFigure {
  id: string;
  name: string;
  definition: string;
  /** the figure as text, or a dash when there is nothing to show */
  value: string;
  /** "likely range a to b", or why none is stated */
  range: string;
  /** what the figure rests on */
  basis: string;
  /** the change against the period before, worded by change(); absent where no change is tested */
  change?: { verdict: Change['verdict']; text: string; delta?: number | null };
  /** the same cells as numbers, for the pulse (#835): this window and the one before, each from the measure's calc */
  num?: { now: Cell; before?: Cell; better?: 'high' | 'low' };
  internal: boolean;
  estimate: boolean;
}

const rangeOf = (m: Measure, c: Cell): string => {
  if (c.value == null) return 'nothing to measure yet';
  if (c.lo != null && c.hi != null && Number.isFinite(c.lo) && Number.isFinite(c.hi)) return `likely range ${m.format(c.lo)} to ${m.format(c.hi)}`;
  if (m.kind === 'ratio') return 'no range stated for a ratio; see the count';
  return 'too few shipments for a range';
};

function changeText(m: Measure, ch: Change): string {
  const base = VERDICT_TEXT[ch.verdict];
  if (ch.delta == null || ch.verdict === 'few') return `Against the ${EXEC_WINDOW_D} days before: ${base}.`;
  const d = m.kind === 'rate' ? `${ch.delta > 0 ? '+' : '−'}${Math.abs(ch.delta * 100).toFixed(1)} points` : `${ch.delta > 0 ? 'up' : 'down'} ${m.format(Math.abs(ch.delta)).replace(/ (late|early)$/, '')}`;
  return `Against the ${EXEC_WINDOW_D} days before: ${d}, ${base}.`;
}

/** The headline shipment measures this person may see, each with its range and its change called by change(). */
export function headlineMeasures(now: Row[], before: Row[], o: { role: Role; teamKind: TeamKind }): HeadlineFigure[] {
  const out: HeadlineFigure[] = [];
  for (const id of EXEC_MEASURES) {
    const m = MEASURE[id];
    if (!m || (m.internal && !seesInternal(o.role)) || !measureShown(o.teamKind, id)) continue;
    const c = m.calc(now);
    const ch = change(m, now, before);
    const b = m.calc(before);
    out.push({
      id,
      name: m.name,
      definition: m.definition,
      value: c.value == null ? '—' : m.format(c.value),
      range: rangeOf(m, c),
      basis: `${c.n.toLocaleString('en-IN')} ${m.internal && id !== 'marginPct' ? 'priced ' : ''}shipments delivered in the last ${EXEC_WINDOW_D} days`,
      change: { verdict: ch.verdict, text: changeText(m, ch), delta: ch.delta },
      num: { now: c, before: b, ...(m.better ? { better: m.better } : {}) },
      internal: !!m.internal,
      estimate: !!m.estimate,
    });
  }
  return out;
}

const pct = (v: number) => `${(v * 100).toFixed(v < 0.1 ? 2 : 1)}%`;

/** Money recovered from carriers against freight spend (definition `recoveryRate`); internal. */
export function recoveredFigure(cases: Parameters<typeof recoveryRate>[0], invoices: readonly InvoiceState[], now: number, role: Role): HeadlineFigure | null {
  if (!seesInternal(role)) return null;
  const to = now + 1;
  const r = recoveryRate(cases, invoices, to - RECOVERY_WINDOW_D * 864e5, to);
  return {
    id: 'recoveryRate',
    name: 'Money recovered from carriers',
    definition: 'Recoveries realised as a share of approved carrier spend in the same period (definition recoveryRate). Prevention is never added.',
    value: r.value == null ? '—' : pct(r.value),
    range: r.value == null ? 'no approved spend in the period' : r.lo != null && r.hi != null ? `likely range ${pct(r.lo)} to ${pct(r.hi)}` : 'too few recoveries for a range',
    num: { now: { value: r.value, n: r.n, ...(r.lo != null && r.hi != null ? { lo: r.lo, hi: r.hi } : {}) }, better: 'high' },
    basis: `${r.n} recoveries realised in the last ${RECOVERY_WINDOW_D} days, ₹${Math.round(r.recoveredInr).toLocaleString('en-IN')} of ₹${Math.round(r.spendInr).toLocaleString('en-IN')} approved spend`,
    internal: true,
    estimate: false,
  };
}

/** Forecast error of the final demand plan over closed periods (definition `demandWmape`). */
export function demandFigure(pairs: readonly DemandPair[]): HeadlineFigure {
  const a = pairs.length ? demandAccuracy(pairs) : null;
  const w = a?.wmape;
  return {
    id: 'demandWmape',
    name: 'Demand plan error (weighted)',
    definition: 'For each closed period, the final plan against what sold: the sum of absolute differences over the sum sold. Lower is better (definition demandWmape).',
    value: w?.value == null ? '—' : pct(w.value),
    range: w?.value == null ? 'no closed period has a final plan yet' : w.lo != null && w.hi != null ? `likely range ${pct(w.lo)} to ${pct(w.hi)}` : 'too few periods for a range',
    num: { now: { value: w?.value ?? null, n: a?.n ?? 0, ...(w?.lo != null && w?.hi != null ? { lo: w.lo, hi: w.hi } : {}) }, better: 'low' },
    basis: a ? `${a.n} series-periods closed with a final plan` : 'no closed period with a final plan',
    internal: false,
    estimate: false,
  };
}

export interface DecisionWaiting {
  processId: string;
  process: string;
  stageId: string;
  stage: string;
  waiting: number;
  overdue: number;
  route: string;
  click?: string[];
}

/** Every live stage with a decision waiting or an item overdue, from the hub's own counts, most overdue first. */
export function decisionsWaiting(defs: readonly ProcessDef[], status: ReadonlyMap<string, ProcessStatus>): DecisionWaiting[] {
  const out: DecisionWaiting[] = [];
  for (const d of defs) {
    if (d.status !== 'live') continue;
    const st = status.get(d.id);
    if (!st) continue;
    st.stages.forEach((s, i) => {
      const sd = d.stages[i];
      if (!sd || sd.coming || (s.waiting <= 0 && s.overdue <= 0)) return;
      out.push({ processId: d.id, process: d.title, stageId: s.id, stage: s.label, waiting: s.waiting, overdue: s.overdue, route: sd.route, click: sd.click });
    });
  }
  return out.sort((a, b) => b.overdue - a.overdue || b.waiting - a.waiting);
}

export interface ProcessLine {
  id: string;
  title: string;
  health: Health;
  line: string;
}
/** One line per live process with its health, as the hub states it. */
export const processLines = (defs: readonly ProcessDef[], status: ReadonlyMap<string, ProcessStatus>): ProcessLine[] =>
  defs.filter((d) => d.status === 'live' && status.has(d.id)).map((d) => {
    const st = status.get(d.id)!;
    return { id: d.id, title: d.title, health: st.health, line: st.line };
  });

export const HEALTH_TEXT: Record<Health, string> = { attention: 'Needs a person', 'in hand': 'In hand', 'not started': 'Not started here', coming: 'Coming' };
