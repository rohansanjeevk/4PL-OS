// Client contracts and quarterly reviews (#126): what was agreed with each client, held in one place and
// used by the screens that already measure against it.
//
//   contract        per client: when a delivery counts as late (hours past plan, per mode), the hours allowed
//                   for proof of delivery, the on-time target, the late-delivery penalty (per late shipment,
//                   per day, a cap per shipment), payment terms, the end date and the notice needed before it.
//                   Set by an admin; each term can carry the passage of the contract it was read from
//   in force        late, proof-of-delivery and exception hours override the lane, mode and tier values
//                   (kernel/sla.ts). The target, the penalty and the payment terms feed the SLA budget, the
//                   cost of lateness and the payables screen; where one of those was changed there after the
//                   contract was saved, the later change holds and the contract screen says so
//   penalty         for each delivery later than plan by more than the contract's allowance: the amount per
//                   late shipment once, plus the amount per day for the days beyond the allowance, up to the
//                   cap. The same sum the twin charges a late future (lateness.ts `chargeFor`), so a forecast
//                   cost and the penalty that follows agree. Measured from recorded deliveries
//   credit          a penalty reaches the client only as a credit note a person approves (billing.ts). A
//                   note raised here carries the period in its reason, which is how what is already credited
//                   is found
//   renewal         the notice deadline is the end date less the notice period; a reminder shows from 60 days
//                   before the deadline
//   review          one quarter for one client, from the same measures as the dashboard: no cost, revenue or
//                   margin (rule 11)
//
// The contract reader follows contract.ts: Claude or rules produce terms, each with its passage, every quoted
// passage and number is checked against the document, and nothing is saved until a person approves it.
// It is in clientcontractread.ts and the review in clientreview.ts: the kernel does not need either at the start (#1392).
import type { KernelEvent, ShipmentState } from './types';
import { numberFormat } from './intl';
import { canonicalRef } from './ref';
import { shipSla } from './sla';
import { chargeFor, type LatenessSettings } from './lateness';
import type { ClientInvoiceState } from './billing';
import type { ClientTerms, ContractState } from './contractseam';

export { CLIENT_CONTRACT_EVENT_FAMILY, CLOCK_KEYS, MODES, MODE_WORD, TERM_KEYS, cleanTerms, clockParts, coveredBy, projectContracts, withContractPenalties, withContractTargets, type ClientContractEvent, type ClientTerms, type ContractState, type TermKey } from './contractseam';

const D = 864e5;
const H = 36e5;
/** Where a contract term is not the value in force because it was changed elsewhere later. */
export function overridden(c: ContractState, targets: Map<string, { onTime: number; at: number }>, lateness: LatenessSettings, payDays: number | undefined): string[] {
  const out: string[] = [];
  const t = targets.get(c.clientId);
  if (c.terms.onTimeTarget != null && t && Math.abs(t.onTime - c.terms.onTimeTarget) > 1e-9) out.push(`The on-time target in force is ${(t.onTime * 100).toFixed(1).replace(/\.0$/, '')}%, set on the SLA budget screen after this contract was saved.`);
  const l = lateness.clients.get(c.clientId);
  const p = c.terms.penalty;
  if (p && l && ((l.perDay ?? 0) !== (p.perDay ?? 0) || (l.perLate ?? 0) !== (p.perLate ?? 0) || (l.cap ?? 0) !== (p.cap ?? 0))) out.push('The late-delivery penalty used for the cost of lateness was changed there after this contract was saved.');
  if (c.terms.paymentDays != null && payDays != null && payDays !== c.terms.paymentDays) out.push(`Payment terms in force are ${payDays} days, set after this contract was saved.`);
  return out;
}

// ---------- penalties ----------
export interface PenaltyRow {
  sid: string;
  deliveredAt: number;
  lateH: number; // hours past plan
  allowanceH: number;
  daysBeyond: number;
  amountInr: number;
  capped: boolean;
}
/** The penalty a recorded delivery carries under the contract, or null when it was on time or there is no clause. */
export function penaltyOf(s: ShipmentState, terms: ClientTerms): PenaltyRow | null {
  const p = terms.penalty;
  if (!p || !s.actualDelivery) return null;
  if (terms.startAt != null && s.actualDelivery < terms.startAt) return null;
  const lateH = (s.actualDelivery - s.plannedEta) / H;
  const allowanceH = shipSla(s).etaDriftH;
  if (lateH <= allowanceH) return null;
  const daysBeyond = (lateH - allowanceH) / 24;
  const full = (p.perLate ?? 0) + (p.perDay ?? 0) * daysBeyond;
  const amount = chargeFor({ perDay: p.perDay ?? 0, perLate: p.perLate ?? 0, cap: p.cap }, daysBeyond);
  return { sid: s.id, deliveredAt: s.actualDelivery, lateH, allowanceH, daysBeyond, amountInr: Math.round(amount * 100) / 100, capped: p.cap != null && full > p.cap };
}
export function penalties(ships: Iterable<ShipmentState>, c: ContractState, from: number, to: number): PenaltyRow[] {
  const out: PenaltyRow[] = [];
  for (const s of ships) {
    if (canonicalRef('client', s.plan.clientId) !== c.clientId || !s.actualDelivery || s.actualDelivery < from || s.actualDelivery >= to) continue;
    const r = penaltyOf(s, c.terms);
    if (r) out.push(r);
  }
  return out.sort((a, b) => b.amountInr - a.amountInr);
}
export const sumInr = (rows: { amountInr: number }[]) => Math.round(rows.reduce((a, r) => a + r.amountInr, 0) * 100) / 100;

// ---------- quarters ----------
export interface Quarter {
  from: number;
  to: number;
  label: string; // 2026-Q4
}
export function quarterOf(t: number, back = 0): Quarter {
  const d = new Date(t);
  let y = d.getUTCFullYear(),
    q = Math.floor(d.getUTCMonth() / 3) - back;
  while (q < 0) (q += 4), y--;
  return { from: Date.UTC(y, q * 3, 1), to: Date.UTC(y, q * 3 + 3, 1), label: `${y}-Q${q + 1}` };
}

// ---------- from a penalty to a credit note ----------
const TAG = 'Late-delivery penalty';
/** The reason a penalty credit note carries. The period in it is how credits already raised are found. */
export const penaltyReason = (q: Quarter, n: number, ref?: string) => `${TAG} ${q.label}: ${n} late deliver${n === 1 ? 'y' : 'ies'}${ref ? ` under contract ${ref}` : ''}`;
/** Credit notes already raised for the client's penalties in a quarter: drafts and approved, not voided. */
export function penaltyCredits(invoices: ClientInvoiceState[], clientId: string, q: Quarter) {
  const notes = invoices.filter((i) => i.clientId === clientId).flatMap((i) => i.credits.filter((c) => c.status !== 'void' && c.reason.startsWith(`${TAG} ${q.label}:`)));
  return { notes, draftInr: sumInr(notes.filter((n) => n.status === 'draft')), approvedInr: sumInr(notes.filter((n) => n.status === 'approved')) };
}
/** The approved invoice with the most room left for a credit, and that room. */
export function creditTarget(invoices: ClientInvoiceState[], clientId: string): { invoice: ClientInvoiceState; roomInr: number } | null {
  let best: { invoice: ClientInvoiceState; roomInr: number } | null = null;
  for (const i of invoices) {
    if (i.clientId !== clientId || i.status !== 'approved') continue;
    const room = Math.round((i.subtotalInr - i.credits.filter((c) => c.status !== 'void').reduce((a, c) => a + c.amountInr, 0)) * 100) / 100;
    if (room > 0 && (!best || room > best.roomInr)) best = { invoice: i, roomInr: room };
  }
  return best;
}

// ---------- renewals ----------
export const REMIND_D = 60;
export type RenewalState = 'ended' | 'notice passed' | 'notice due' | 'ok';
export interface Renewal {
  clientId: string;
  renewalAt: number;
  noticeBy: number;
  state: RenewalState;
  days: number; // to the notice deadline while it is ahead, otherwise to the end date (negative once ended)
}
/** Contracts with an end date, soonest deadline first. */
/** One contract's renewal state (#722 reuses this for carrier and warehouse contracts too, so the
 *  notice arithmetic has one definition): the notice deadline is the end date less the notice period. */
export function renewalOf(renewalAt: number, noticeDays: number | undefined, now: number): Omit<Renewal, 'clientId'> {
  const noticeBy = renewalAt - (noticeDays ?? 0) * D;
  const state: RenewalState = now >= renewalAt ? 'ended' : now >= noticeBy ? 'notice passed' : noticeBy - now <= REMIND_D * D ? 'notice due' : 'ok';
  return { renewalAt, noticeBy, state, days: Math.ceil(((state === 'ok' || state === 'notice due' ? noticeBy : renewalAt) - now) / D) };
}
export function renewals(contracts: Map<string, ContractState>, now: number): Renewal[] {
  const out: Renewal[] = [];
  for (const c of contracts.values()) {
    if (c.terms.renewalAt == null) continue;
    out.push({ clientId: c.clientId, ...renewalOf(c.terms.renewalAt, c.terms.noticeDays, now) });
  }
  return out.sort((a, b) => a.noticeBy - b.noticeBy);
}
export const renewalText = (r: Renewal) =>
  r.state === 'ended'
    ? `Ended ${-r.days} day${r.days === -1 ? '' : 's'} ago`
    : r.state === 'notice passed'
      ? `Notice deadline has passed; ends in ${r.days} day${r.days === 1 ? '' : 's'}`
      : r.state === 'notice due'
        ? `Give notice or renew within ${r.days} day${r.days === 1 ? '' : 's'}`
        : `Notice deadline in ${r.days} days`;

// ---------- wording shared by the review and the reader ----------
export const inr = (v: number) => `₹${numberFormat('en-IN', { maximumFractionDigits: 0 }).format(v)}`;
export const hrs = (h: number) => (h >= 48 ? `${(h / 24).toFixed(1).replace(/\.0$/, '')} days` : `${Math.round(h * 10) / 10} hours`);

/** Events this module reads, for the type union. */
export type ClientContractEvents = Extract<KernelEvent, { type: 'CLIENT_CONTRACT_SET' }>;
