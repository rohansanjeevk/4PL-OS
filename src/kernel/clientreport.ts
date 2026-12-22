// What a client sees of its own service (#489): a monthly SLA scorecard against its own contract, the value the 4PL
// delivered for it, and the quarterly review pack, each shared with the client portal by an admin.
//
// Every figure comes from the catalogue in metrics.ts (the on-time rate and its range) or from valueDelivered in
// value.ts; nothing is computed a second way here. Measured and estimated value lines stay apart (rule 10), each
// estimate keeps its assumption, and nothing internal goes in: no cost, revenue, margin or carrier rate (rule 11). The
// line for delay cost avoided by approved plans is left out of the client's copy, since it is net of what the moves
// cost us. A simulated report is never shared (rule 8).
import type { KernelEvent } from './types';
import type { Row } from './metrics';
import { MEASURE } from './metrics';
import type { ClientTerms } from './clientcontract';
import { MODE_WORD } from './clientcontract';
import type { ValueLine } from './value';
import type { Target } from './slabudget';
import type { Mode } from './types';
import type { FamilyId } from './eventfamily';

const MODES: Mode[] = ['ocean', 'air', 'road', 'warehouse'];

const hrs = (h: number) => (h >= 48 ? `${(h / 24).toFixed(1).replace(/\.0$/, '')} days` : `${Math.round(h * 10) / 10} hours`);

export interface Scorecard {
  clientId: string;
  month: string; // YYYY-MM
  partial: boolean; // the month was not over when the scorecard was made
  delivered: number;
  onTime: { value: number | null; lo: number | null; hi: number | null; n: number };
  target: { value: number; source: 'contract' | 'agreed' | 'standard' };
  verdict: 'met' | 'below, within the range' | 'missed' | 'no deliveries';
  late: number; // deliveries late under the contract's allowance
  allowedLate: number; // late deliveries the target allows for the deliveries made
  lateRule: string; // what counts as late, in words
  pod: { limitH: number; source: 'contract' | 'standard'; overdue: number; of: number };
  simulated: boolean;
}

export interface ScorecardInput {
  clientId: string;
  month: string;
  now: number;
  monthTo: number;
  rows: Row[]; // the client's deliveries in the month (metrics.buildRows)
  target: Target;
  terms?: ClientTerms;
  podLimitH: number; // sla.podHours: the contract's where it says, the tier's otherwise
  podOverdue: number; // deliveries in the month whose proof of delivery came later than the limit, or not at all
  simulated: boolean;
}

/** The month's scorecard: on time against the contract target with its range, late deliveries against what the target allows, and proof of delivery against the contract's hours. */
export function scorecard(x: ScorecardInput): Scorecard {
  const ot = MEASURE.onTime.calc(x.rows);
  const t = x.terms;
  const target = t?.onTimeTarget != null ? { value: t.onTimeTarget, source: 'contract' as const } : { value: x.target.value, source: x.target.source === 'set' ? ('agreed' as const) : ('standard' as const) };
  const late = x.rows.filter((r) => !r.onTime).length;
  const verdict: Scorecard['verdict'] = ot.value == null ? 'no deliveries' : ot.value >= target.value ? 'met' : (ot.hi ?? 1) >= target.value ? 'below, within the range' : 'missed';
  const modes = MODES.filter((m) => t?.late?.[m] != null);
  const lateRule = modes.length
    ? `Late means more than ${modes.map((m) => `${hrs(t!.late![m]!)} after plan by ${MODE_WORD[m]}`).join(', ')}, as the contract says; other modes use the standard allowance.`
    : 'No late allowance is set in the contract, so the standard allowance for each mode applies.';
  return {
    clientId: x.clientId,
    month: x.month,
    partial: x.now < x.monthTo,
    delivered: x.rows.length,
    onTime: { value: ot.value, lo: ot.lo ?? null, hi: ot.hi ?? null, n: ot.n ?? x.rows.length },
    target,
    verdict,
    late,
    allowedLate: Math.floor((1 - target.value) * x.rows.length + 1e-9),
    lateRule,
    pod: { limitH: t?.podH ?? x.podLimitH, source: t?.podH != null ? 'contract' : 'standard', overdue: x.podOverdue, of: x.rows.length },
    simulated: x.simulated,
  };
}

/** Deliveries in `rows` whose proof of delivery came after the limit or has not come: the POD_MISSING exceptions raised on them. */
export function podOverdue(rows: Row[], exceptions: { shipmentId: string; rule: string }[]): number {
  const ids = new Set(rows.map((r) => r.id));
  return new Set(exceptions.filter((e) => e.rule === 'POD_MISSING' && ids.has(e.shipmentId)).map((e) => e.shipmentId)).size;
}

export interface ValueReportLine {
  id: 'overbilling' | 'warnings' | 'hours';
  title: string;
  basis: 'measured' | 'estimated';
  amount: number;
  unit: 'INR' | 'count' | 'hours';
  headline: string;
  assumption?: string; // an estimate always says what it rests on
}
/** The client's copy of the value lines: overbilling caught, early warnings and manual work replaced, without the records behind them. */
export function valueReport(lines: ValueLine[]): ValueReportLine[] {
  const out: ValueReportLine[] = [];
  for (const l of lines) {
    if (l.id === 'plans') continue; // net of what the moves cost: internal
    out.push({ id: l.id, title: l.title, basis: l.basis, amount: Math.round(l.amount * 10) / 10, unit: l.unit, headline: l.headline, ...(l.basis === 'estimated' ? { assumption: l.how } : {}) });
  }
  return out;
}

export interface ClientReport {
  scorecard: Scorecard;
  value: ValueReportLine[];
}
export type ClientReportEvent =
  | { type: 'CLIENT_REPORT_SHARED'; clientId: string; month: string; report: ClientReport }
  | { type: 'REVIEW_PACK_SHARED'; clientId: string; quarter: string; from: number; md: string };

export const REVIEW_PACK_MAX = 30_000;
const MONTH_RE = /^\d{4}-\d{2}$/;
const QUARTER_RE = /^\d{4}-Q[1-4]$/;

/** The event that shares a month's report with the client. Admin only (rule 4: a person approves what reaches a client); never simulated. */
export function shareReportEvent(r: ClientReport, isAdmin: boolean): Extract<ClientReportEvent, { type: 'CLIENT_REPORT_SHARED' }> {
  if (!isAdmin) throw new Error('Only an admin can share a report with the client.');
  if (r.scorecard.simulated) throw new Error('This report rests on practice data: it cannot be shared with a client.');
  if (!MONTH_RE.test(r.scorecard.month)) throw new Error('The month must be written as YYYY-MM.');
  if (!r.scorecard.clientId) throw new Error('The report has no client.');
  return { type: 'CLIENT_REPORT_SHARED', clientId: r.scorecard.clientId, month: r.scorecard.month, report: { scorecard: r.scorecard, value: valueOnly(r.value) } };
}
const valueOnly = (v: ValueReportLine[]) => v.filter((l) => l.id !== ('plans' as string));

/** The event that shares a quarterly review pack (clientcontract.quarterReview) with the client. Admin only; never simulated. */
export function sharePackEvent(p: { clientId: string; quarter: string; from: number; md: string; simulated: boolean }, isAdmin: boolean): Extract<ClientReportEvent, { type: 'REVIEW_PACK_SHARED' }> {
  if (!isAdmin) throw new Error('Only an admin can share a review pack with the client.');
  if (p.simulated) throw new Error('This pack rests on practice data: it cannot be shared with a client.');
  if (!QUARTER_RE.test(p.quarter)) throw new Error('The quarter must be written as YYYY-Qn.');
  if (!p.md.trim()) throw new Error('The pack is empty.');
  if (p.md.length > REVIEW_PACK_MAX) throw new Error(`The pack is over ${REVIEW_PACK_MAX.toLocaleString('en-IN')} characters: too long to share.`);
  return { type: 'REVIEW_PACK_SHARED', clientId: p.clientId, quarter: p.quarter, from: p.from, md: p.md };
}
export const shareReportKey = (clientId: string, period: string, version: number) => `client-report:${clientId}:${period}:${version}`;

/** Reports shared with a client, newest month first; a month shared again shows its latest version. */
export function sharedReports(events: readonly KernelEvent[], clientId: string): { month: string; at: number; report: ClientReport }[] {
  const by = new Map<string, { month: string; at: number; report: ClientReport }>();
  for (const e of events as readonly (KernelEvent & { clientId?: string; month?: string; report?: ClientReport })[]) {
    if (e.type !== 'CLIENT_REPORT_SHARED' || e.clientId !== clientId || !e.month || !e.report?.scorecard || e.report.scorecard.simulated) continue;
    const had = by.get(e.month);
    if (!had || e.recordedAt >= had.at) by.set(e.month, { month: e.month, at: e.recordedAt, report: e.report });
  }
  return [...by.values()].sort((a, b) => b.month.localeCompare(a.month));
}
/** Review packs shared with a client, newest quarter first; the latest version of each quarter. */
export function sharedPacks(events: readonly KernelEvent[], clientId: string): { quarter: string; at: number; md: string }[] {
  const by = new Map<string, { quarter: string; at: number; md: string }>();
  for (const e of events as readonly (KernelEvent & { clientId?: string; quarter?: string; md?: string })[]) {
    if (e.type !== 'REVIEW_PACK_SHARED' || e.clientId !== clientId || !e.quarter || typeof e.md !== 'string') continue;
    const had = by.get(e.quarter);
    if (!had || e.recordedAt >= had.at) by.set(e.quarter, { quarter: e.quarter, at: e.recordedAt, md: e.md });
  }
  return [...by.values()].sort((a, b) => b.quarter.localeCompare(a.quarter));
}

/** The scorecard in words, for the portal and the team's preview. */
export function scorecardLines(s: Scorecard): { label: string; value: string }[] {
  const f = MEASURE.onTime.format;
  const ot = s.onTime;
  return [
    { label: 'Shipments delivered', value: String(s.delivered) },
    { label: 'Delivered on time', value: ot.value == null ? '–' : `${f(ot.value)} (range ${f(ot.lo ?? 0)} to ${f(ot.hi ?? 1)})` },
    { label: 'On-time target', value: `${f(s.target.value)}${s.target.source === 'contract' ? ' (contract)' : s.target.source === 'agreed' ? ' (agreed)' : ' (standard, to be agreed)'}${s.verdict === 'no deliveries' ? '' : `: ${s.verdict}`}` },
    { label: 'Late deliveries', value: `${s.late}, against ${s.allowedLate} the target allows for ${s.delivered} deliver${s.delivered === 1 ? 'y' : 'ies'}` },
    { label: 'Proof of delivery', value: `${s.pod.overdue} of ${s.pod.of} later than ${hrs(s.pod.limitH)}${s.pod.source === 'contract' ? ' (contract)' : ' (standard)'}` },
  ];
}

/** Security-pack family of each ClientReportEvent (#487, per-module maps). */
export const CLIENT_REPORT_EVENT_FAMILY: Record<ClientReportEvent['type'], FamilyId> = {
  CLIENT_REPORT_SHARED: 'exceptions',
  REVIEW_PACK_SHARED: 'exceptions',
};
