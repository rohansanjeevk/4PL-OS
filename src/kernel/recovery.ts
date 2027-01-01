// Recovery ledger and gainshare (#566): money asked back from carriers, whether it came back, and the share of it
// the team bills its client.
//
//   recovery case   every amount the team asks a carrier for: overcharged or duplicate invoice lines, charges with no
//                   evidence, loss and damage claims, service-failure credits, demurrage disputes. Opened from freight
//                   audit, from the claims desk, or by hand. Steps are events: raised, acknowledged (with the carrier's
//                   reference), agreed, realised (credit note, deduction from a later payment run, or refund, with its
//                   reference), rejected, written off. A chase sent by a person is an event too, and moves the next
//                   chase date. Only realised money counts as recovered
//   types           an open list (`registerRecoveryType`): a new detector (#567) adds a type without changing the ledger;
//                   a case of a type this build does not know is still projected and shown by its id
//   gainshare       per client, set by an admin (GAINSHARE_TERMS_SET): the share of realised recoveries, optionally per
//                   type, a cap and a minimum per period (month, quarter or year), and whether prevention is hidden,
//                   reported or charged
//   prevention      overbilling stopped before payment: an approved carrier invoice approved for less than it billed,
//                   when no recovery case covers it. Measured from the audit, kept apart and never added to recoveries
//   statement       per client per month: the recoveries realised that month with their evidence, the share of each,
//                   prevention on its own line, the cap and the minimum; the share invoice goes through client billing
//                   (with GST where billing applies it). The client sees recoveries and the fee, nothing else
//
// Pure: reads events, writes nothing. The kernel writes through `k.record` (area 'recovery'); the practice cases for
// the sandbox are built here and written only where `k.canSimulate`.
import { exactMoney, numberFormat } from './intl';
import * as clock from './clock';
import type { KernelEvent, ShipmentState } from './types';
import type { InvoiceState } from './audit';
import { conv } from './audit';
import type { ClaimState } from './claims';
import type { Ccy } from './orders';
import type { InvoiceLineOut } from './billing';
import { CLIENT, PARTY } from './ref';
import { evtId, hash, rng } from './ids';
import type { FamilyId } from './eventfamily';

const D = 864e5;
const r2 = (v: number) => Math.round(v * 100) / 100;
const inrText = (v: number) => `₹${numberFormat('en-IN', { maximumFractionDigits: 2 }).format(r2(v))}`;

// ---------- types of recovery: an open list ----------
export interface RecoveryTypeDef {
  id: string;
  label: string;
  /** where a case of this type usually comes from */
  from: 'audit' | 'claim' | 'manual';
  blurb: string;
}
const TYPES = new Map<string, RecoveryTypeDef>();
/** Add a type of recovery (a new detector, #567). The ledger, statement and value view need no change. */
export function registerRecoveryType(d: RecoveryTypeDef) {
  if (!/^[a-z][a-z0-9-]{1,39}$/.test(d.id)) throw new Error(`A recovery type id is lower case letters, digits and hyphens: ${d.id}`);
  TYPES.set(d.id, d);
}
for (const d of [
  { id: 'overcharge', label: 'Overcharge', from: 'audit', blurb: 'Invoice lines above the contract, already included, or with no contract basis' },
  { id: 'duplicate', label: 'Duplicate billing', from: 'audit', blurb: 'The same charge billed twice' },
  { id: 'no-evidence', label: 'Charge with no evidence', from: 'audit', blurb: 'A charge the event log does not support' },
  { id: 'claim', label: 'Loss or damage claim', from: 'claim', blurb: 'Damage, shortage or delay claimed from the carrier' },
  { id: 'service-failure', label: 'Service failure credit', from: 'manual', blurb: 'A credit the contract gives for a missed service level' },
  { id: 'demurrage', label: 'Demurrage or detention dispute', from: 'manual', blurb: 'Container charges the carrier or terminal should not have billed' },
  // the detectors' types (#567, findings.ts)
  { id: 'reweigh', label: 'Weight and size correction', from: 'audit', blurb: 'Billed chargeable weight above the weight and size on our documents or product master' },
  { id: 'rebate', label: 'Volume rebate or tier', from: 'audit', blurb: 'A volume tier in the contract the month reached, not applied by the carrier' },
  { id: 'index', label: 'Currency or fuel index error', from: 'audit', blurb: 'Fuel percentage or exchange rate above the contract index on the date' },
  { id: 'overpayment', label: 'Overpayment', from: 'audit', blurb: 'Paid twice, paid more than approved, or approved above its lines' },
  { id: 'gst-input', label: 'GST input credit follow-up', from: 'audit', blurb: 'Carrier invoice missing from the GST supplier statement: ask the carrier to file. Realise it once the credit shows' },
  { id: 'parcel-zone', label: 'Parcel zone error', from: 'audit', blurb: 'A parcel billed in a dearer zone than its pincodes fall in on the published sheet (#698, parcel.ts)' },
  { id: 'post-payment', label: 'Post-payment audit', from: 'audit', blurb: 'Found by the monthly audit of invoices already paid' },
  { id: 'eu-carbon', label: 'EU carbon surcharge', from: 'audit', blurb: 'An EU ETS or FuelEU Maritime surcharge above, or outside, what the contract allows (#1034, eucarbon.ts)' },
  { id: 'other', label: 'Other', from: 'manual', blurb: 'Anything else asked back from a carrier' },
] as RecoveryTypeDef[])
  registerRecoveryType(d);
export const recoveryTypes = (): RecoveryTypeDef[] => [...TYPES.values()];
export const typeLabel = (id: string) => TYPES.get(id)?.label ?? id;

// ---------- cases and events ----------
export type RecoverySource =
  | { kind: 'audit'; invoiceId: string; invoiceNumber: string; lines: number[] }
  | { kind: 'claim'; claimId: string }
  | { kind: 'manual' }
  /** opened by a person from a detector's finding (#567, findings.ts); `lines` are the invoice lines it takes */
  | { kind: 'finding'; findingId: string; rule: string; lines?: { invoiceId: string; n: number }[] };
export interface RecoveryCase {
  id: string;
  type: string;
  partyId: string;
  /** whose freight it was: the client a share is billed to; absent when no shipment ties it to one */
  clientId?: string;
  shipmentId?: string;
  ref?: string;
  ccy: Ccy;
  amount: number;
  /** the amount asked, in rupees at the rate on the day it was raised */
  amountInr: number;
  description: string;
  /** what backs the case, one line each (at most 20) */
  evidence: string[];
  source: RecoverySource;
  /** days between chases, when not the usual */
  chaseDays?: number;
  /** a practice case written in the sandbox */
  sample?: boolean;
}
export type RealiseHow = 'credit-note' | 'deduction' | 'refund';
export const HOW_LABEL: Record<RealiseHow, string> = { 'credit-note': 'Credit note received', deduction: 'Deducted from a payment run', refund: 'Refunded' };
export interface GainshareTerms {
  /** percent of each realised recovery */
  sharePct: number;
  /** percent per recovery type, in place of sharePct */
  byType?: Record<string, number>;
  /** most the fee can come to in a period, rupees before GST */
  capInr?: number;
  /** least the fee comes to in a period, rupees before GST */
  minimumInr?: number;
  period: 'month' | 'quarter' | 'year';
  /** prevention (overbilling stopped before payment): left off the statement, shown on it, or charged at preventionPct */
  prevention: 'hidden' | 'reported' | 'charged';
  preventionPct?: number;
  /** the terms hold from this time (the time they were set when absent) */
  validFrom?: number;
}
export type RecoveryEvent =
  | { type: 'RECOVERY_RAISED'; case: RecoveryCase }
  | { type: 'RECOVERY_ACKNOWLEDGED'; caseId: string; ref?: string }
  | { type: 'RECOVERY_AGREED'; caseId: string; amount: number; amountInr: number; ref?: string }
  | { type: 'RECOVERY_REALISED'; caseId: string; how: RealiseHow; ref: string; amount: number; amountInr: number; runId?: string }
  | { type: 'RECOVERY_REJECTED'; caseId: string; note: string }
  | { type: 'RECOVERY_WRITTEN_OFF'; caseId: string; note: string }
  | { type: 'RECOVERY_CHASED'; caseId: string; note?: string }
  | { type: 'GAINSHARE_TERMS_SET'; clientId: string; terms: GainshareTerms | null; sample?: boolean }
  // an admin shares a month's statement with the client (#569): the client's copy only, as clientStatement returns it
  | { type: 'GAINSHARE_STATEMENT_SHARED'; clientId: string; month: string; statement: ClientStatement };

/** Security-pack family of each RecoveryEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const RECOVERY_EVENT_FAMILY: Record<RecoveryEvent['type'], FamilyId> = {
  RECOVERY_RAISED: 'audit',
  RECOVERY_ACKNOWLEDGED: 'audit',
  RECOVERY_AGREED: 'audit',
  RECOVERY_REALISED: 'audit',
  RECOVERY_REJECTED: 'audit',
  RECOVERY_WRITTEN_OFF: 'audit',
  RECOVERY_CHASED: 'audit',
  GAINSHARE_TERMS_SET: 'audit',
  GAINSHARE_STATEMENT_SHARED: 'audit',
};

/** Event types that only an admin may write. Checked by the writer and the screen, and by the database (ADMIN_ONLY, #569). */
export const GAINSHARE_ADMIN = 'GAINSHARE_TERMS_SET';

export function caseErrors(c: Partial<RecoveryCase>): string[] {
  const e: string[] = [];
  if (!c.id || /\|/.test(c.id)) e.push('The case needs an id.');
  if (!c.type || !/^[a-z][a-z0-9-]{1,39}$/.test(c.type)) e.push('Choose a type of recovery.');
  if (!c.partyId) e.push('Choose the carrier.');
  if (!(typeof c.amount === 'number' && c.amount > 0 && isFinite(c.amount))) e.push('The amount asked must be above 0.');
  if (!(typeof c.amountInr === 'number' && c.amountInr > 0)) e.push('The amount in rupees must be above 0.');
  if (!c.description?.trim()) e.push('Say what is being asked back.');
  if ((c.description?.length ?? 0) > 500) e.push('Keep the description under 500 characters.');
  if (!Array.isArray(c.evidence) || c.evidence.length > 20 || c.evidence.some((x) => typeof x !== 'string' || x.length > 400)) e.push('Evidence is at most 20 lines of 400 characters.');
  if (c.chaseDays != null && !(c.chaseDays >= 1 && c.chaseDays <= 90)) e.push('Chase every 1 to 90 days.');
  return e;
}
const pctOk = (v: unknown) => typeof v === 'number' && v >= 0 && v <= 100 && isFinite(v);
export function termsErrors(t: GainshareTerms): string[] {
  const e: string[] = [];
  if (!pctOk(t.sharePct)) e.push('The share is a percentage from 0 to 100.');
  for (const [k, v] of Object.entries(t.byType ?? {})) if (!pctOk(v)) e.push(`The share for ${typeLabel(k)} is a percentage from 0 to 100.`);
  if (t.capInr != null && !(t.capInr > 0)) e.push('A cap must be above 0.');
  if (t.minimumInr != null && !(t.minimumInr >= 0)) e.push('A minimum cannot be below 0.');
  if (t.capInr != null && t.minimumInr != null && t.minimumInr > t.capInr) e.push('The minimum cannot be above the cap.');
  if (!['month', 'quarter', 'year'].includes(t.period)) e.push('Choose a period: month, quarter or year.');
  if (!['hidden', 'reported', 'charged'].includes(t.prevention)) e.push('Say whether prevention is hidden, reported or charged.');
  if (t.prevention === 'charged' && t.preventionPct != null && !pctOk(t.preventionPct)) e.push('The share of prevention is a percentage from 0 to 100.');
  return e;
}
/** Build the terms event; refuses anyone but an admin, and terms that fail the checks. */
export function termsEvent(clientId: string, terms: GainshareTerms | null, isAdmin: boolean): Extract<RecoveryEvent, { type: 'GAINSHARE_TERMS_SET' }> {
  if (!isAdmin) throw new Error('Only an admin can set gainshare terms.');
  if (!clientId) throw new Error('Choose a client.');
  if (terms) {
    const err = termsErrors(terms);
    if (err.length) throw new Error(err.join(' '));
  }
  return { type: 'GAINSHARE_TERMS_SET', clientId, terms };
}

// ---------- the ledger ----------
export type RecoveryStatus = 'raised' | 'acknowledged' | 'agreed' | 'realised' | 'rejected' | 'written-off';
export const STATUS_LABEL: Record<RecoveryStatus, string> = { raised: 'Raised', acknowledged: 'Acknowledged', agreed: 'Agreed', realised: 'Realised', rejected: 'Rejected', 'written-off': 'Written off' };
export const OPEN: RecoveryStatus[] = ['raised', 'acknowledged', 'agreed'];
/** Days from the last step or chase to the next chase, by status. */
export const CHASE_DAYS: Record<'raised' | 'acknowledged' | 'agreed', number> = { raised: 10, acknowledged: 14, agreed: 7 };
export interface RecoveryState extends RecoveryCase {
  status: RecoveryStatus;
  raisedAt: number;
  raisedBy: string;
  carrierRef?: string;
  ackAt?: number;
  agreedAt?: number;
  agreedAmount?: number;
  agreedInr?: number;
  realisedAt?: number;
  realisedAmount?: number;
  /** realised, rupees at the rate on the day it came back; 0 until then */
  realisedInr: number;
  how?: RealiseHow;
  realisedRef?: string;
  runId?: string;
  closedAt?: number;
  note?: string;
  chases: { at: number; by: string; note?: string }[];
  /** the last step or chase */
  lastTouch: number;
  /** null once closed */
  nextChase: number | null;
  simulated: boolean;
  /** what settling the invoice's dispute took off this case (#1605): with it the case asks for the rest, or is closed by it */
  settled?: { credit: number; at: number; by: string; ref?: string; /** what the case asked before */ of: number };
}
/** Said where a credit note's number would stand when nobody recorded one. */
export const NO_CREDIT_REF = 'credit note number not recorded';
/** Why a case closed when its dispute was settled with no credit. */
export const CARRIER_RIGHT = 'The carrier was right';
export interface TermsVersion {
  terms: GainshareTerms | null;
  from: number;
  by: string;
  at: number;
  sample: boolean;
}
export interface RecoveryLedger {
  cases: RecoveryState[];
  byId: Map<string, RecoveryState>;
  /** every terms version per client, oldest first */
  terms: Map<string, TermsVersion[]>;
}
export function realiseErrors(c: Pick<RecoveryState, 'status' | 'amount'> | undefined, how: string, ref: string, amount: number): string[] {
  const e: string[] = [];
  if (!c) return ['No such case.'];
  if (!OPEN.includes(c.status)) e.push('Only an open case can be realised.');
  if (!(how in HOW_LABEL)) e.push('Say how the money came back.');
  if (!ref?.trim()) e.push('Give the reference: the credit note, payment run or refund.');
  if (!(amount > 0)) e.push('The amount must be above 0.');
  if (amount > c.amount + 0.005) e.push('More than was asked cannot be realised.');
  return e;
}
/** Shares of a credit across the cases it closes, in proportion to what each asked or agreed; the last takes the rounding. */
export function splitCredit(cases: Pick<RecoveryState, 'id' | 'amount' | 'agreedAmount'>[], credit: number): Map<string, number> {
  const w = cases.map((c) => c.agreedAmount ?? c.amount);
  const sum = w.reduce((a, b) => a + b, 0);
  const out = new Map<string, number>();
  let left = r2(Math.min(credit, cases.reduce((a, c) => a + c.amount, 0)));
  cases.forEach((c, i) => {
    const v = i === cases.length - 1 ? left : r2((credit * w[i]) / (sum || 1));
    out.set(c.id, r2(Math.min(v, c.amount, left)));
    left = r2(left - out.get(c.id)!);
  });
  return out;
}
type Settled = { invoiceId: string; credit: number; at: number; by: string; ref?: string; lines?: number[]; asked?: number };
/** Whether a case asks for lines the settled dispute was about. Without a dispute on record it is any line of the invoice. */
function aboutDispute(c: RecoveryCase, s: Settled): boolean {
  const lines = c.source.kind === 'audit' && c.source.invoiceId === s.invoiceId ? c.source.lines : c.source.kind === 'finding' && c.source.lines?.length && c.source.lines.every((l) => l.invoiceId === s.invoiceId) ? c.source.lines.map((l) => l.n) : null;
  return !!lines && (!s.lines || lines.every((n) => s.lines!.includes(n)));
}
/**
 * How a settled dispute leaves the open cases about it (#1605). With no credit the carrier was right and they close. A credit
 * closes what it covers and leaves the rest open: the part that came back becomes a closed case of its own beside it
 * (`<id>:credit`), so what is asked, what came back and what is open add up wherever cases are counted.
 */
function settleCases(byId: Map<string, RecoveryState>, s: Settled, credit: number, only?: RecoveryState) {
  const cases = (only ? [only] : [...byId.values()]).filter((c) => OPEN.includes(c.status) && aboutDispute(c, s));
  if (!cases.length) return;
  if (s.credit === 0) {
    for (const c of cases) Object.assign(c, { status: 'rejected', note: CARRIER_RIGHT, closedAt: Math.max(s.at, c.raisedAt), lastTouch: Math.max(s.at, c.raisedAt), settled: { credit: 0, at: s.at, by: s.by, of: c.amount } });
    return;
  }
  const shares = splitCredit(cases, credit);
  for (const c of cases) {
    const got = shares.get(c.id)!;
    if (!(got > 0)) continue;
    const at = Math.max(s.at, c.raisedAt);
    const settled = { credit: got, at: s.at, by: s.by, ...(s.ref ? { ref: s.ref } : {}), of: c.amount };
    const back = { status: 'realised' as const, realisedAt: at, realisedAmount: got, realisedInr: r2((c.amountInr * got) / c.amount), how: 'credit-note' as const, realisedRef: s.ref ?? '', closedAt: at, lastTouch: at, settled };
    const rest = r2(c.amount - got);
    // an agreed case is done when what was agreed has come
    if (rest < 0.005 || (c.agreedAmount != null && got >= c.agreedAmount - 0.005)) {
      Object.assign(c, back);
      continue;
    }
    const part = `${c.id}:credit`;
    byId.set(part, { ...c, ...back, id: part, amount: got, amountInr: back.realisedInr, chases: [], ...(c.agreedAmount != null ? { agreedAmount: got, agreedInr: back.realisedInr } : {}) });
    Object.assign(c, {
      amount: rest,
      amountInr: r2(c.amountInr - back.realisedInr),
      ...(c.agreedAmount != null ? { agreedAmount: r2(c.agreedAmount - got), agreedInr: r2((c.agreedInr ?? 0) - back.realisedInr) } : {}),
      lastTouch: Math.max(c.lastTouch, at),
      settled,
    });
  }
}
type Ev = KernelEvent & { type: string; [k: string]: unknown };
export function projectRecoveries(events: readonly KernelEvent[], now: number): RecoveryLedger {
  const byId = new Map<string, RecoveryState>();
  const terms = new Map<string, TermsVersion[]>();
  const disputes = new Map<string, { lines: number[]; amount: number }>();
  const settledBy = new Map<string, Settled>();
  // A settlement is applied once everything written at the same moment is read: the Finance desk writes the closing of its
  // cases with it, and that money is not taken off twice. What a case had back before counts towards the credit too
  let waiting: Settled[] = [];
  const settle = () => {
    for (const s of waiting) {
      settledBy.set(s.invoiceId, s);
      const back = [...byId.values()].filter((c) => c.status === 'realised' && aboutDispute(c, s)).reduce((a, c) => a + (c.realisedAmount ?? 0), 0);
      settleCases(byId, s, Math.max(0, r2(s.credit - back)));
    }
    waiting = [];
  };
  for (const e0 of events) {
    const e = e0 as Ev;
    if (waiting.length && e.recordedAt > waiting[0].at) settle();
    if (e.type === 'INVOICE_DISPUTED') {
      const d = e as unknown as { invoiceId: string; lines: number[]; amount: number };
      if (!settledBy.has(d.invoiceId)) disputes.set(d.invoiceId, { lines: d.lines ?? [], amount: d.amount });
      continue;
    }
    if (e.type === 'DISPUTE_SETTLED') {
      const d = e as unknown as { invoiceId: string; credit: number; ref?: string };
      const about = disputes.get(d.invoiceId);
      if (Number.isFinite(d.credit) && d.credit >= 0) waiting.push({ invoiceId: d.invoiceId, credit: d.credit, at: e.recordedAt, by: e.actor, ...(d.ref ? { ref: d.ref } : {}), ...(about ? { lines: about.lines, asked: about.amount } : {}) });
      continue;
    }
    if (!e.type.startsWith('RECOVERY_') && e.type !== 'GAINSHARE_TERMS_SET') continue;
    if (e.type === 'GAINSHARE_TERMS_SET') {
      const t = e.terms as GainshareTerms | null;
      if (t && termsErrors(t).length) continue;
      const list = terms.get(e.clientId as string) ?? [];
      list.push({ terms: t, from: t?.validFrom ?? e.occurredAt, by: e.actor, at: e.recordedAt, sample: !!e.sample || e.source === 'sim' });
      list.sort((a, b) => a.from - b.from || a.at - b.at);
      terms.set(e.clientId as string, list);
      continue;
    }
    if (e.type === 'RECOVERY_RAISED') {
      const c = e.case as RecoveryCase;
      if (byId.has(c?.id) || caseErrors(c).length) continue;
      byId.set(c.id, { ...c, evidence: [...c.evidence], status: 'raised', raisedAt: e.occurredAt, raisedBy: e.actor, realisedInr: 0, chases: [], lastTouch: e.occurredAt, nextChase: null, simulated: !!c.sample || e.source === 'sim' });
      // a case opened after its dispute was settled may ask for the whole amount again (before #1593): all the cases about it
      // together can ask only for what the credit left
      const s = c.source.kind === 'audit' || c.source.kind === 'finding' ? [...settledBy.values()].find((x) => aboutDispute(c, x)) : undefined;
      if (s?.asked != null) {
        const open = [...byId.values()].filter((x) => OPEN.includes(x.status) && aboutDispute(x, s)).reduce((a, x) => a + x.amount, 0);
        const over = r2(Math.min(s.credit, open - Math.max(0, s.asked - s.credit)));
        if (s.credit === 0 || over > 0.005) settleCases(byId, s, Math.min(over, c.amount), byId.get(c.id));
      }
      continue;
    }
    const c = byId.get(e.caseId as string);
    if (!c) continue;
    const open = OPEN.includes(c.status);
    if (e.type === 'RECOVERY_ACKNOWLEDGED' && c.status === 'raised') {
      Object.assign(c, { status: 'acknowledged', ackAt: e.occurredAt, carrierRef: (e.ref as string) || c.carrierRef, lastTouch: e.occurredAt });
    } else if (e.type === 'RECOVERY_AGREED' && (c.status === 'raised' || c.status === 'acknowledged')) {
      const amt = e.amount as number;
      if (!(amt > 0) || amt > c.amount + 0.005) continue;
      Object.assign(c, { status: 'agreed', agreedAt: e.occurredAt, agreedAmount: amt, agreedInr: e.amountInr as number, carrierRef: (e.ref as string) || c.carrierRef, ackAt: c.ackAt ?? e.occurredAt, lastTouch: e.occurredAt });
    } else if (e.type === 'RECOVERY_REALISED') {
      // money recorded in full on a case the credit had already covered in part: only the rest is new
      const over = !!c.settled && open && (e.amount as number) > c.amount;
      const got = over ? { amount: c.amount, inr: c.amountInr } : { amount: e.amount as number, inr: e.amountInr as number };
      if (realiseErrors(c, e.how as string, e.ref as string, got.amount).length || !(got.inr > 0)) continue;
      Object.assign(c, { status: 'realised', realisedAt: e.occurredAt, realisedAmount: got.amount, realisedInr: r2(got.inr), how: e.how, realisedRef: String(e.ref).trim(), runId: e.runId as string | undefined, closedAt: e.occurredAt, lastTouch: e.occurredAt });
    } else if ((e.type === 'RECOVERY_REJECTED' || e.type === 'RECOVERY_WRITTEN_OFF') && open) {
      Object.assign(c, { status: e.type === 'RECOVERY_REJECTED' ? 'rejected' : 'written-off', closedAt: e.occurredAt, note: e.note as string, lastTouch: e.occurredAt });
    } else if (e.type === 'RECOVERY_CHASED' && open) {
      c.chases.push({ at: e.occurredAt, by: e.actor, note: e.note as string | undefined });
      c.lastTouch = Math.max(c.lastTouch, e.occurredAt);
    }
  }
  settle();
  for (const c of byId.values()) {
    const s = c.status;
    c.nextChase = s === 'raised' || s === 'acknowledged' || s === 'agreed' ? c.lastTouch + (c.chaseDays ?? CHASE_DAYS[s]) * D : null;
  }
  void now;
  const cases = [...byId.values()].sort((a, b) => b.raisedAt - a.raisedAt || a.id.localeCompare(b.id));
  return { cases, byId, terms };
}
export const isOpen = (c: Pick<RecoveryState, 'status'>) => OPEN.includes(c.status);
export const ageDays = (c: Pick<RecoveryState, 'raisedAt' | 'closedAt'>, now: number) => Math.max(0, Math.floor(((c.closedAt ?? now) - c.raisedAt) / D));
export const chaseDue = (c: Pick<RecoveryState, 'nextChase'>, now: number) => c.nextChase != null && c.nextChase <= now;

export type RecoveryQueue = 'all' | 'open' | 'due' | 'finished';
/** One queue at a time (#1856): open and due mean what isOpen and chaseDue say, so the queue and the
 *  chase count in the page head never disagree. Finished is realised, rejected or written off. */
export function filterRecoveries<T extends Pick<RecoveryState, 'status' | 'nextChase'>>(cases: readonly T[], queue: RecoveryQueue, now: number): T[] {
  if (queue === 'all') return [...cases];
  if (queue === 'open') return cases.filter(isOpen);
  if (queue === 'due') return cases.filter((c) => isOpen(c) && chaseDue(c, now));
  return cases.filter((c) => !isOpen(c));
}

// ---------- opening cases from audit and claims ----------
const AUDIT_TYPE: Record<string, string> = { over: 'overcharge', included: 'overcharge', unexpected: 'overcharge', duplicate: 'duplicate', 'no-evidence': 'no-evidence' };
// tax that fits no usual rate is asked about for the part that does not fit, not for the whole tax (#1628)
const overOf = (m: InvoiceState['matches'][number]) => (m.status === 'duplicate' || (m.status === 'no-evidence' && m.code !== 'TAX') ? m.amount : Math.max(0, m.variance));
/**
 * What each flagged line is still over the contract, by line number, once the bill is decided (#1593). The part of the bill
 * that was not approved, a credit as a rule, is money the team kept or has had back, so it comes off the lines it was
 * about: those in dispute, or all that are flagged. It is shared in proportion, and the last line takes the rounding.
 * A dispute settled with no credit means that the person found the carrier right, so nothing is over. Money paid before the
 * credit was agreed is a finding of its own (`paid-over` in findings.ts), so it is not asked for here as well.
 */
function stillOver(inv: InvoiceState): Map<number, number> {
  const flagged = inv.matches.filter((m) => AUDIT_TYPE[m.status] && overOf(m) > 0);
  const out = new Map(flagged.map((m) => [m.n, r2(overOf(m))]));
  if (inv.approvedAmount == null) return out; // not decided: all of it is in question
  const about = inv.dispute ? flagged.filter((m) => inv.dispute!.lines.includes(m.n)) : flagged;
  if (inv.credit === 0) {
    for (const m of about) out.set(m.n, 0);
    return out;
  }
  const sum = about.reduce((a, m) => a + out.get(m.n)!, 0);
  const whole = Math.min(sum, Math.max(0, r2(inv.total - inv.approvedAmount) || 0));
  let left = whole;
  about.forEach((m, i) => {
    const over = out.get(m.n)!;
    const off = Math.max(0, Math.min(over, i === about.length - 1 ? left : r2((whole * over) / sum)));
    out.set(m.n, r2(over - off));
    left = r2(left - off);
  });
  return out;
}
/**
 * Cases for an invoice's flagged lines, one per client and type: overcharged, duplicate or unsupported lines. A line
 * already in a case (not rejected) is left out, so opening twice is harmless. The amount asked is the overbilled part
 * (the whole line for a duplicate or a line with no evidence), in the invoice's currency, less what was never paid or has
 * been credited (`stillOver`).
 */
export function casesFromInvoice(inv: InvoiceState, ships: Map<string, ShipmentState>, ledger: Pick<RecoveryLedger, 'cases'>, at = clock.now()): RecoveryCase[] {
  const taken = new Set<number>();
  for (const c of ledger.cases) {
    if (c.status === 'rejected') continue;
    if (c.source.kind === 'audit' && c.source.invoiceId === inv.id) for (const n of c.source.lines) taken.add(n);
    // a line a person took into a case from a finding (#567) is not offered again
    if (c.source.kind === 'finding') for (const l of c.source.lines ?? []) if (l.invoiceId === inv.id) taken.add(l.n);
  }
  const over = stillOver(inv);
  const groups = new Map<string, { type: string; clientId?: string; shipmentId?: string; lines: InvoiceState['matches'] }>();
  for (const m of inv.matches) {
    const type = AUDIT_TYPE[m.status];
    if (!type || taken.has(m.n) || !(over.get(m.n)! > 0)) continue;
    // an EU carbon line with no contract on record is a question to the carrier, not a claim (#1034, eucarbon.ts)
    if (m.status === 'no-evidence' && (m.code === 'ETS' || m.code === 'FUELEU')) continue;
    const s = m.shipmentId ? ships.get(m.shipmentId) : undefined;
    const key = `${s?.plan.clientId ?? ''}|${type}`;
    const g = groups.get(key) ?? { type, clientId: s?.plan.clientId, shipmentId: s?.id, lines: [] };
    if (g.shipmentId !== s?.id) g.shipmentId = undefined;
    g.lines.push(m);
    groups.set(key, g);
  }
  const out: RecoveryCase[] = [];
  for (const g of groups.values()) {
    const amount = r2(g.lines.reduce((a, m) => a + over.get(m.n)!, 0));
    if (!(amount > 0)) continue;
    const lines = g.lines.map((m) => m.n);
    const evidence = g.lines.slice(0, 16).map((m) => `Line ${m.n} ${m.description}: billed ${exactMoney(m.amount, inv.ccy)}${m.expected != null ? `, contract ${exactMoney(m.variance > 0 ? m.amount - r2(m.variance) : m.expected, inv.ccy)}` : ''}. ${m.why}`);
    if (inv.dispute) evidence.push(`Disputed on ${new Date(inv.dispute.at).toISOString().slice(0, 10)}${inv.dispute.attached?.length ? ` with ${inv.dispute.attached.length} documents attached` : ''}${inv.dispute.letter ? `: "${inv.dispute.letter.subject}"` : ''}`);
    if (inv.credit) evidence.push(`Settled with a credit of ${exactMoney(inv.credit, inv.ccy)}: what is asked here is what was paid over the contract after it`);
    if (inv.duplicateOf) evidence.push(`Invoice number already received as ${inv.duplicateOf}`);
    const s = g.shipmentId ? ships.get(g.shipmentId) : undefined;
    out.push({
      id: `RC${hash(`audit:${inv.id}:${lines.join(',')}:${g.type}`).slice(0, 9).toUpperCase()}`,
      type: g.type,
      partyId: inv.partyId,
      ...(g.clientId ? { clientId: g.clientId } : {}),
      ...(s ? { shipmentId: s.id, ref: s.plan.ref } : {}),
      ccy: inv.ccy,
      amount,
      amountInr: r2(conv(amount, inv.ccy, 'INR')),
      description: `${typeLabel(g.type)} on invoice ${inv.number}, line${lines.length > 1 ? 's' : ''} ${lines.join(', ')}`,
      evidence: evidence.slice(0, 20),
      source: { kind: 'audit', invoiceId: inv.id, invoiceNumber: inv.number, lines },
    });
  }
  void at;
  return out;
}
/** A case for a claim, unless one is already open or realised for it. */
export function caseFromClaim(c: ClaimState, ledger: Pick<RecoveryLedger, 'cases'>, evidence: string[] = []): RecoveryCase | null {
  if (ledger.cases.some((x) => x.source.kind === 'claim' && x.source.claimId === c.id && x.status !== 'rejected')) return null;
  if (!(c.amount > 0) || c.status === 'Rejected' || c.status === 'Withdrawn') return null;
  return {
    id: `RC${hash(`claim:${c.id}`).slice(0, 9).toUpperCase()}`,
    type: 'claim',
    partyId: c.partyId,
    ...(c.clientId ? { clientId: c.clientId } : {}),
    shipmentId: c.shipmentId,
    ref: c.ref,
    ccy: c.ccy,
    amount: r2(c.amount),
    amountInr: r2(c.amountInr),
    description: `${c.kind[0].toUpperCase()}${c.kind.slice(1)} claim on ${c.ref}, leg ${c.legSeq}: ${c.description}`.slice(0, 500),
    evidence: [...(c.filedRef ? [`Claim filed with the carrier, reference ${c.filedRef}`] : []), ...(c.noticeRef ? [`Notice given, reference ${c.noticeRef}`] : []), ...evidence].slice(0, 20).map((x) => x.slice(0, 400)),
    source: { kind: 'claim', claimId: c.id },
  };
}
/** Invoices with flagged lines not yet in a case, and claims with no case: what can be opened now. */
export function candidates(invoices: InvoiceState[], claims: ClaimState[], ships: Map<string, ShipmentState>, ledger: Pick<RecoveryLedger, 'cases'>) {
  return {
    invoices: invoices.filter((i) => casesFromInvoice(i, ships, ledger).length > 0),
    claims: claims.filter((c) => caseFromClaim(c, ledger) != null),
  };
}

// ---------- follow-up ----------
export const AGE_BUCKETS = ['0 to 30 days', '31 to 60 days', '61 to 90 days', 'Over 90 days'] as const;
export const bucketOf = (days: number) => (days <= 30 ? 0 : days <= 60 ? 1 : days <= 90 ? 2 : 3);
export interface AgeRow {
  partyId: string;
  n: number;
  askedInr: number[];
  total: number;
  chaseDue: number;
}
/** Open cases by carrier and how long since they were raised: amounts asked, rupees. */
export function ageing(cases: RecoveryState[], now: number): AgeRow[] {
  const m = new Map<string, AgeRow>();
  for (const c of cases) {
    if (!isOpen(c)) continue;
    const r = m.get(c.partyId) ?? { partyId: c.partyId, n: 0, askedInr: [0, 0, 0, 0], total: 0, chaseDue: 0 };
    r.n++;
    r.askedInr[bucketOf(ageDays(c, now))] += c.amountInr;
    r.total += c.amountInr;
    if (chaseDue(c, now)) r.chaseDue++;
    m.set(c.partyId, r);
  }
  return [...m.values()].sort((a, b) => b.total - a.total);
}
export const SIM_CHASE_NOTE = 'Practice data: this case is simulated. Do not send this message to a carrier.';
/** A chase message by rules, for a person to read, change and send themselves. Nothing is sent from here. */
export function chaseDraft(c: RecoveryState, now: number): { subject: string; body: string } {
  const carrier = PARTY[c.partyId]?.name ?? c.partyId;
  const sum = (v: number) => exactMoney(v, c.ccy);
  const amt = sum(c.amount);
  // the dispute was settled for part of it (#1605): thank them for that, and ask only for the rest
  const part = c.settled?.credit ? c.settled : undefined;
  const days = ageDays(c, now);
  const ref = c.carrierRef ? ` (your reference ${c.carrierRef})` : '';
  const ask =
    c.status === 'agreed'
      ? `You agreed on ${new Date(c.agreedAt!).toISOString().slice(0, 10)} to ${exactMoney(c.agreedAmount ?? c.amount, c.ccy)}${ref}. Please send the credit note or refund, or confirm we may deduct it from our next payment.`
      : c.status === 'acknowledged'
        ? `You acknowledged it${ref}. Please confirm the amount you will credit and when.`
        : `We have not yet had a reply. Please acknowledge it and confirm the credit.`;
  const lines = [
    `Dear ${carrier} team,`,
    '',
    `We wrote ${days} day${days === 1 ? '' : 's'} ago asking for ${part ? sum(part.of) : amt}: ${c.description}.`,
    ...(part ? [`Thank you for the credit of ${sum(part.credit)}${part.ref ? `, credit note ${part.ref}` : ''}, which we recorded on ${new Date(part.at).toISOString().slice(0, 10)}. That leaves ${amt}, and this message is about that amount only.`] : []),
    ask,
    '',
    'What it rests on:',
    ...c.evidence.slice(0, 8).map((x) => `- ${x}`),
    '',
    'Regards,',
  ];
  if (c.simulated) lines.unshift(SIM_CHASE_NOTE, '');
  return { subject: `${c.simulated ? '[Practice] ' : ''}Reminder: ${typeLabel(c.type).toLowerCase()} ${c.ref ?? c.id}, ${amt}`, body: lines.join('\n') };
}

// ---------- prevention ----------
export interface PreventionRow {
  invoiceId: string;
  number: string;
  partyId: string;
  clientId?: string;
  at: number;
  inr: number;
}
/**
 * Overbilling stopped before payment: each approved carrier invoice approved for less than it billed, split across
 * clients by the flagged lines' shipments (unassigned when none). An invoice any recovery case covers is left out, so
 * the same money is never counted as both prevented and recovered.
 */
export function prevention(invoices: InvoiceState[], ships: Map<string, ShipmentState>, ledger: Pick<RecoveryLedger, 'cases'>): PreventionRow[] {
  const covered = new Set<string>();
  for (const c of ledger.cases) {
    if (c.status === 'rejected') continue;
    if (c.source.kind === 'audit') covered.add(c.source.invoiceId);
    else if (c.source.kind === 'finding') for (const l of c.source.lines ?? []) covered.add(l.invoiceId);
  }
  const out: PreventionRow[] = [];
  for (const i of invoices) {
    if ((i.status !== 'Approved' && i.status !== 'Exported') || covered.has(i.id) || i.approvedAmount == null) continue;
    const stopped = i.total - i.approvedAmount;
    if (!(stopped > 0.005)) continue;
    const inr = conv(stopped, i.ccy, 'INR');
    const flagged = i.matches.filter((m) => AUDIT_TYPE[m.status]);
    const weight = new Map<string, number>();
    for (const m of flagged) {
      const cid = (m.shipmentId && ships.get(m.shipmentId)?.plan.clientId) || '';
      weight.set(cid, (weight.get(cid) ?? 0) + Math.max(0.01, overOf(m)));
    }
    if (!weight.size) weight.set('', 1);
    const w = [...weight.values()].reduce((a, b) => a + b, 0);
    for (const [cid, x] of weight) out.push({ invoiceId: i.id, number: i.number, partyId: i.partyId, ...(cid ? { clientId: cid } : {}), at: i.approvedAt ?? i.date, inr: r2((inr * x) / w) });
  }
  return out;
}

// ---------- gainshare statement ----------
export const monthKey = (t: number) => new Date(t).toISOString().slice(0, 7);
export function monthBounds(month: string): { from: number; to: number } {
  const [y, m] = month.split('-').map(Number);
  return { from: Date.UTC(y, m - 1, 1), to: Date.UTC(y, m, 1) };
}
/** The months of the period a month falls in, oldest first, ending with that month. */
export function periodMonths(month: string, period: GainshareTerms['period']): string[] {
  const [y, m] = month.split('-').map(Number);
  const first = period === 'month' ? m : period === 'quarter' ? m - ((m - 1) % 3) : 1;
  const out: string[] = [];
  for (let k = first; k <= m; k++) out.push(`${y}-${String(k).padStart(2, '0')}`);
  return out;
}
export const periodEnds = (month: string, period: GainshareTerms['period']) => {
  const m = Number(month.slice(5));
  return period === 'month' || (period === 'quarter' ? m % 3 === 0 : m === 12);
};
/** The terms in force at a moment: the latest version that holds from before it. */
export function termsAt(versions: TermsVersion[] | undefined, t: number): GainshareTerms | null {
  let cur: GainshareTerms | null = null;
  for (const v of versions ?? []) if (v.from < t) cur = v.terms;
  return cur;
}
export const shareOf = (t: GainshareTerms, type: string) => t.byType?.[type] ?? t.sharePct;
export interface StatementLine {
  caseId: string;
  type: string;
  typeLabel: string;
  partyId: string;
  carrier: string;
  ref?: string;
  description: string;
  realisedAt: number;
  how: RealiseHow;
  realisedRef: string;
  askedInr: number;
  realisedInr: number;
  pct: number;
  feeInr: number;
  evidence: string[];
  simulated: boolean;
}
export interface GainshareStatement {
  clientId: string;
  month: string;
  from: number;
  to: number;
  terms: GainshareTerms | null;
  lines: StatementLine[];
  /** realised recoveries this month: measured */
  recoveredInr: number;
  feeOnRecoveriesInr: number;
  /** prevention this month, never added to recoveredInr; null when the terms hide it */
  prevention: { inr: number; invoices: number; charged: boolean; pct: number; feeInr: number } | null;
  /** fee before the cap and minimum */
  grossFeeInr: number;
  /** fee already counted in earlier months of the same period */
  earlierInPeriodInr: number;
  /** taken off by the cap (0 or more) */
  capCutInr: number;
  /** added to reach the minimum, in the period's last month */
  minimumTopUpInr: number;
  /** the fee for the month, before GST */
  feeInr: number;
  notes: string[];
  simulated: boolean;
}
export interface StatementInput {
  ledger: Pick<RecoveryLedger, 'cases' | 'terms'>;
  prevention: PreventionRow[];
}
function monthRaw(inp: StatementInput, clientId: string, month: string, t: GainshareTerms | null) {
  const { from, to } = monthBounds(month);
  const lines: StatementLine[] = inp.ledger.cases
    .filter((c) => c.status === 'realised' && c.clientId === clientId && c.realisedAt! >= from && c.realisedAt! < to)
    .sort((a, b) => a.realisedAt! - b.realisedAt! || a.id.localeCompare(b.id))
    .map((c) => {
      const pct = t ? shareOf(t, c.type) : 0;
      return { caseId: c.id, type: c.type, typeLabel: typeLabel(c.type), partyId: c.partyId, carrier: PARTY[c.partyId]?.name ?? c.partyId, ref: c.ref, description: c.description, realisedAt: c.realisedAt!, how: c.how!, realisedRef: c.realisedRef!, askedInr: c.amountInr, realisedInr: c.realisedInr, pct, feeInr: r2((c.realisedInr * pct) / 100), evidence: c.evidence, simulated: c.simulated };
    });
  const prev = inp.prevention.filter((p) => p.clientId === clientId && p.at >= from && p.at < to);
  const prevInr = r2(prev.reduce((a, p) => a + p.inr, 0));
  const charged = t?.prevention === 'charged';
  const ppct = charged ? (t!.preventionPct ?? t!.sharePct) : 0;
  const prevention = t && t.prevention !== 'hidden' ? { inr: prevInr, invoices: new Set(prev.map((p) => p.invoiceId)).size, charged, pct: ppct, feeInr: charged ? r2((prevInr * ppct) / 100) : 0 } : null;
  const feeOnRecoveriesInr = r2(lines.reduce((a, l) => a + l.feeInr, 0));
  const gross = r2(feeOnRecoveriesInr + (prevention?.feeInr ?? 0));
  return { from, to, lines, prevention, feeOnRecoveriesInr, gross };
}
/**
 * The gainshare statement for a client and month. Only realised recoveries count, each at its type's share. The cap
 * and the minimum are for the terms' period: a month's fee is cut so the period's fees stay within the cap, and in the
 * period's last month a top-up brings them to the minimum. Prevention is its own line, never added to recoveries.
 */
export function gainshareStatement(inp: StatementInput, clientId: string, month: string): GainshareStatement {
  const { to } = monthBounds(month);
  const t = termsAt(inp.ledger.terms.get(clientId), to);
  const notes: string[] = [];
  let earlier = 0;
  if (t && t.period !== 'month')
    for (const m of periodMonths(month, t.period).slice(0, -1)) {
      const tm = termsAt(inp.ledger.terms.get(clientId), monthBounds(m).to);
      if (!tm) continue;
      const raw = monthRaw(inp, clientId, m, tm);
      earlier = r2(earlier + (t.capInr != null ? Math.max(0, Math.min(raw.gross, t.capInr - earlier)) : raw.gross));
    }
  const raw = monthRaw(inp, clientId, month, t);
  let fee = raw.gross;
  let capCut = 0;
  if (t?.capInr != null) {
    const room = Math.max(0, t.capInr - earlier);
    if (fee > room) {
      capCut = r2(fee - room);
      fee = r2(room);
      notes.push(`The cap of ${inrText(t.capInr)} per ${t.period} took ${inrText(capCut)} off the fee.`);
    }
  }
  let topUp = 0;
  if (t?.minimumInr && periodEnds(month, t.period)) {
    const total = r2(earlier + fee);
    if (total < t.minimumInr) {
      topUp = r2(t.minimumInr - total);
      fee = r2(fee + topUp);
      notes.push(`The minimum of ${inrText(t.minimumInr)} per ${t.period} added ${inrText(topUp)}.`);
    }
  }
  if (!t) notes.push('No gainshare terms are in force for this client this month: no fee is due.');
  const simulated = raw.lines.some((l) => l.simulated) || !!inp.ledger.terms.get(clientId)?.some((v) => v.sample);
  return {
    clientId,
    month,
    from: raw.from,
    to: raw.to,
    terms: t,
    lines: raw.lines,
    recoveredInr: r2(raw.lines.reduce((a, l) => a + l.realisedInr, 0)),
    feeOnRecoveriesInr: raw.feeOnRecoveriesInr,
    prevention: raw.prevention,
    grossFeeInr: raw.gross,
    earlierInPeriodInr: earlier,
    capCutInr: capCut,
    minimumTopUpInr: topUp,
    feeInr: t ? fee : 0,
    notes,
    simulated,
  };
}
/** What the client may see of a statement: recoveries and the fee. No margin, no carrier cost, no internal note. */
export function clientStatement(st: GainshareStatement) {
  return {
    client: CLIENT[st.clientId]?.name ?? st.clientId,
    month: st.month,
    lines: st.lines.map((l) => ({ type: l.typeLabel, carrier: l.carrier, ref: l.ref, description: l.description, realisedOn: new Date(l.realisedAt).toISOString().slice(0, 10), how: HOW_LABEL[l.how], reference: l.realisedRef, recoveredInr: l.realisedInr, sharePct: l.pct, feeInr: l.feeInr, evidence: l.evidence })),
    recoveredInr: st.recoveredInr,
    prevention: st.prevention ? { inr: st.prevention.inr, charged: st.prevention.charged, sharePct: st.prevention.pct, feeInr: st.prevention.feeInr } : null,
    capCutInr: st.capCutInr,
    minimumTopUpInr: st.minimumTopUpInr,
    feeInr: st.feeInr,
    simulated: st.simulated,
  };
}
export type ClientStatement = ReturnType<typeof clientStatement>;
/**
 * Share a month's statement with the client portal (#569). Only an admin, only the client's copy (recoveries and the
 * fee: no margin, no internal note), and never a statement that rests on practice cases or sample terms (rule 8).
 * The database copies it to the client from named fields only (client_safe), and refuses it from anyone but an admin.
 */
export function shareStatementEvent(st: GainshareStatement, isAdmin: boolean): Extract<RecoveryEvent, { type: 'GAINSHARE_STATEMENT_SHARED' }> {
  if (!isAdmin) throw new Error('Only an admin can share a statement with the client.');
  if (st.simulated) throw new Error('This statement rests on practice cases or sample terms: it cannot be shared with a client.');
  if (!st.terms) throw new Error('No gainshare terms are in force for this client this month: there is nothing to share.');
  if (!/^\d{4}-\d{2}$/.test(st.month)) throw new Error('The month must be written as YYYY-MM.');
  return { type: 'GAINSHARE_STATEMENT_SHARED', clientId: st.clientId, month: st.month, statement: clientStatement(st) };
}
export const shareStatementKey = (clientId: string, month: string, version: number) => `gainshare-shared:${clientId}:${month}:${version}`;
/** The statements shared with a client, newest month first; a month shared again shows its latest version. */
export function sharedStatements(events: readonly KernelEvent[], clientId: string): { month: string; at: number; statement: ClientStatement }[] {
  const by = new Map<string, { month: string; at: number; statement: ClientStatement }>();
  for (const e of events as readonly (KernelEvent & { clientId?: string; month?: string; statement?: ClientStatement })[]) {
    if (e.type !== 'GAINSHARE_STATEMENT_SHARED' || e.clientId !== clientId || !e.month || !e.statement || e.statement.simulated) continue;
    const had = by.get(e.month);
    if (!had || e.recordedAt >= had.at) by.set(e.month, { month: e.month, at: e.recordedAt, statement: e.statement });
  }
  return [...by.values()].sort((a, b) => b.month.localeCompare(a.month));
}
export const shareLineId = (clientId: string, month: string, part: 'rec' | 'prev' | 'min') => `gainshare:${clientId}:${month}:${part}`;
/**
 * The share invoice's lines for client billing: the fee on recoveries, the fee on prevention when charged (both cut
 * in proportion when the cap applies), and the minimum top-up. SAC 9967; billing works out GST as for any line.
 * Empty when no fee is due, or when billing already holds a line for this client and month (`billed`).
 */
export function shareInvoiceLines(st: GainshareStatement, billed: Map<string, string> = new Map()): InvoiceLineOut[] {
  if (!(st.feeInr > 0) || (['rec', 'prev', 'min'] as const).some((p) => billed.has(shareLineId(st.clientId, st.month, p)))) return [];
  const at = st.to - 1;
  const k = st.grossFeeInr > 0 ? (st.grossFeeInr - st.capCutInr) / st.grossFeeInr : 0;
  const out: InvoiceLineOut[] = [];
  const rec = r2(st.feeOnRecoveriesInr * k);
  const prev = r2((st.prevention?.feeInr ?? 0) * k);
  const sim = st.simulated ? ' (simulated)' : '';
  if (rec > 0) out.push({ shipmentId: shareLineId(st.clientId, st.month, 'rec'), ref: `Gainshare ${st.month}`, deliveredAt: at, amountInr: rec, how: `Share of ${inrText(st.recoveredInr)} recovered from carriers in ${st.month} (${st.lines.length} recover${st.lines.length === 1 ? 'y' : 'ies'})${st.capCutInr ? ', after the cap' : ''}${sim}`, sac: '9967' });
  if (prev > 0) out.push({ shipmentId: shareLineId(st.clientId, st.month, 'prev'), ref: `Gainshare ${st.month}`, deliveredAt: at, amountInr: prev, how: `${st.prevention!.pct}% of ${inrText(st.prevention!.inr)} overbilling stopped before payment in ${st.month}${st.capCutInr ? ', after the cap' : ''}${sim}`, sac: '9967' });
  if (st.minimumTopUpInr > 0) out.push({ shipmentId: shareLineId(st.clientId, st.month, 'min'), ref: `Gainshare ${st.month}`, deliveredAt: at, amountInr: st.minimumTopUpInr, how: `Top-up to the minimum fee of ${inrText(st.terms?.minimumInr ?? 0)} per ${st.terms?.period}${sim}`, sac: '9967' });
  // rounding: the lines add up to the fee
  const sum = r2(out.reduce((a, l) => a + l.amountInr, 0));
  if (out.length && Math.abs(sum - st.feeInr) >= 0.01) out[0].amountInr = r2(out[0].amountInr + st.feeInr - sum);
  return out;
}

// ---------- practice cases for the sandbox ----------
const PRACTICE_ACTORS = ['practice:asha', 'practice:ravi', 'practice:meera'];
const PRACTICE_PLAN: { type: string; outcome: RecoveryStatus; how?: RealiseHow }[] = [
  { type: 'overcharge', outcome: 'realised', how: 'credit-note' },
  { type: 'overcharge', outcome: 'realised', how: 'deduction' },
  { type: 'duplicate', outcome: 'realised', how: 'credit-note' },
  { type: 'no-evidence', outcome: 'agreed' },
  { type: 'claim', outcome: 'realised', how: 'refund' },
  { type: 'claim', outcome: 'acknowledged' },
  { type: 'service-failure', outcome: 'realised', how: 'credit-note' },
  { type: 'demurrage', outcome: 'rejected' },
  { type: 'overcharge', outcome: 'raised' },
  { type: 'demurrage', outcome: 'realised', how: 'deduction' },
  { type: 'duplicate', outcome: 'written-off' },
  { type: 'other', outcome: 'raised' },
];
/**
 * Practice recoveries across every type for the sandbox: cases raised over the last four months, taken through to
 * their outcomes, on the sample carriers and clients (a delivered shipment's reference where one exists), plus sample
 * gainshare terms for clients without any. Deterministic; every case is marked a sample and written as simulated.
 * Refuses outside the sandbox.
 */
export function practiceRecoveries(opts: { canSimulate: boolean; now: number; clients: string[]; carriers: string[]; ships: ShipmentState[]; ledger: Pick<RecoveryLedger, 'cases' | 'terms'>; seed?: number }): KernelEvent[] {
  if (!opts.canSimulate) throw new Error('Practice recoveries are written only in the sandbox.');
  const { now, clients, carriers } = opts;
  if (!clients.length || !carriers.length) return [];
  const round = opts.ledger.cases.filter((c) => c.sample).length;
  const rand = rng((opts.seed ?? 566) + round * 7919);
  const out: KernelEvent[] = [];
  const ev = (key: string, at: number, actor: string, body: Record<string, unknown>) =>
    out.push({ id: evtId('sim', 'recovery', key, body.type as string), aggregateId: `_recovery:${key.split(':')[0]}`, shipmentId: '_recovery', occurredAt: at, recordedAt: at, source: 'sim', actor, ...body } as unknown as KernelEvent);
  for (const cid of clients)
    if (!opts.ledger.terms.get(cid)?.length) {
      const i = clients.indexOf(cid);
      const terms: GainshareTerms = [
        { sharePct: 25, period: 'month', prevention: 'reported' },
        { sharePct: 20, byType: { claim: 10 }, capInr: 150000, period: 'quarter', prevention: 'charged', preventionPct: 5 },
        { sharePct: 30, minimumInr: 15000, period: 'month', prevention: 'hidden' },
      ][i % 3] as GainshareTerms;
      ev(`terms-${cid}:${round}`, now - 200 * D, 'practice:admin', { type: 'GAINSHARE_TERMS_SET', clientId: cid, terms: { ...terms, validFrom: now - 200 * D }, sample: true });
    }
  const delivered = opts.ships.filter((s) => s.actualDelivery != null);
  PRACTICE_PLAN.forEach((p, i) => {
    const clientId = clients[i % clients.length];
    const partyId = carriers[Math.floor(rand() * carriers.length)];
    const s = delivered.filter((x) => x.plan.clientId === clientId)[Math.floor(rand() * 20)];
    const raised = now - Math.round((10 + rand() * 110) * D);
    const amountInr = Math.round(4000 + rand() * 60000);
    const id = `RCP${hash(`practice:${round}:${i}`).slice(0, 8).toUpperCase()}`;
    const actor = PRACTICE_ACTORS[i % PRACTICE_ACTORS.length];
    const c: RecoveryCase = {
      id,
      type: p.type,
      partyId,
      clientId,
      ...(s ? { shipmentId: s.id, ref: s.plan.ref } : {}),
      ccy: 'INR',
      amount: amountInr,
      amountInr,
      description: `Practice: ${typeLabel(p.type).toLowerCase()}${s ? ` on ${s.plan.ref}` : ''}`,
      evidence: [`Simulated: ${TYPES.get(p.type)?.blurb ?? typeLabel(p.type)}`, `Practice case ${i + 1} of ${PRACTICE_PLAN.length}, made up for the sandbox`],
      source: { kind: 'manual' },
      sample: true,
    };
    ev(`${id}:raise`, raised, actor, { type: 'RECOVERY_RAISED', case: c });
    let t = raised;
    const step = () => (t = Math.min(now - D, t + Math.round((3 + rand() * 14) * D)));
    if (p.outcome === 'raised') return;
    const cref = `CR-${hash(id).slice(0, 6).toUpperCase()}`;
    ev(`${id}:ack`, step(), actor, { type: 'RECOVERY_ACKNOWLEDGED', caseId: id, ref: cref });
    if (p.outcome === 'acknowledged') return;
    if (p.outcome === 'rejected' || p.outcome === 'written-off') {
      ev(`${id}:close`, step(), actor, p.outcome === 'rejected' ? { type: 'RECOVERY_REJECTED', caseId: id, note: 'Practice: carrier showed the charge was in the contract' } : { type: 'RECOVERY_WRITTEN_OFF', caseId: id, note: 'Practice: too small to pursue further' });
      return;
    }
    const agreed = Math.round(amountInr * (0.7 + rand() * 0.3));
    ev(`${id}:agree`, step(), actor, { type: 'RECOVERY_AGREED', caseId: id, amount: agreed, amountInr: agreed, ref: cref });
    if (p.outcome === 'agreed') return;
    const realisedRef = p.how === 'credit-note' ? `CN-${hash(`${id}cn`).slice(0, 6).toUpperCase()}` : p.how === 'deduction' ? `PR-practice-${hash(`${id}pr`).slice(0, 4).toUpperCase()}` : `RF-${hash(`${id}rf`).slice(0, 6).toUpperCase()}`;
    ev(`${id}:realise`, step(), actor, { type: 'RECOVERY_REALISED', caseId: id, how: p.how, ref: realisedRef, amount: agreed, amountInr: agreed });
  });
  return out;
}
