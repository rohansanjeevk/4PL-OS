// Early payment for carriers against audited invoices (#515, the sandbox part): a carrier waiting on an approved invoice
// can be paid now by a lender, and the payer's payment run pays the lender on the due date instead. Only a regulated
// lender may ever lend (a bank, an NBFC or TReDS, under RBI's digital lending rules); this slice has a simulated lender
// only, in the sandbox, with made-up terms. No money moves, and nothing here is an offer of credit.
//
//   eligible   an approved carrier invoice (through audit, approved by the payer) that is payable, not paid, in no
//              live payment run, due at least 3 days from now, with no open or accepted request
//   request    the team asks on the carrier's behalf, with the payer's consent to show the lender the invoice, its
//              audit result and the approval (EARLYPAY_REQUESTED)
//   offer      the lender's own terms: what it pays the carrier now, its fee, when it pays and when it is repaid, and
//              until when the offer stands (EARLYPAY_OFFERED), or a refusal with its reason (EARLYPAY_REFUSED)
//   decision   accepted or declined for the carrier before the offer expires (EARLYPAY_DECIDED, admin only: it changes
//              who the payment run pays)
//   settled    the payment run carrying the invoice pays the lender the invoice's net on the due date; once that run
//              is approved and its date has passed, the invoice is settled
//   our fee    recorded only from the lender's statement (EARLYPAY_STATEMENT), internal like margin (rule 11)
//
// Each party sees only its part (carrierView, payerView, lenderView). Every event here is refused in the live
// workspace: the projection ignores events written there.
import type { KernelEvent } from './types';
import type { FamilyId } from './eventfamily';
import type { Payable, PayRunState } from './payables';
import type { Workspace } from './work';

const D = 864e5;
export const EARLYPAY_MIN_DAYS = 3;
export const EARLYPAY_NOTE = 'Simulated lender and made-up terms, for practice only. Not an offer of credit; no money moves.';

export type EarlyPayEvent =
  | { type: 'EARLYPAY_REQUESTED'; requestId: string; invoiceId: string; lenderId: string; payerConsent: true; simulated: true }
  | { type: 'EARLYPAY_OFFERED'; requestId: string; lenderId: string; netInr: number; advanceInr: number; feeInr: number; days: number; payOn: number; repayOn: number; expiresAt: number; simulated: true }
  | { type: 'EARLYPAY_REFUSED'; requestId: string; lenderId: string; reason: string; simulated: true }
  | { type: 'EARLYPAY_DECIDED'; requestId: string; decision: 'accepted' | 'declined' }
  | { type: 'EARLYPAY_STATEMENT'; requestId: string; lenderId: string; repaidInr: number; ourFeeInr: number; simulated: true };

/** Security-pack family of each EarlyPayEvent (#487). */
export const EARLYPAY_EVENT_FAMILY: Record<EarlyPayEvent['type'], FamilyId> = {
  EARLYPAY_REQUESTED: 'billing',
  EARLYPAY_OFFERED: 'billing',
  EARLYPAY_REFUSED: 'billing',
  EARLYPAY_DECIDED: 'billing',
  EARLYPAY_STATEMENT: 'billing',
};

/** What a lender is shown about one invoice, with the payer's consent: nothing else of the team's. */
export interface LenderInvoiceView {
  requestId: string;
  invoiceNumber: string;
  carrier: string;
  /** what the payer will repay on the due date: the invoice's net of TDS, in INR */
  netInr: number;
  dueAt: number;
  auditPassed: true;
  payerApproved: true;
}
export type LenderQuote =
  | { ok: true; advanceInr: number; feeInr: number; days: number; payOn: number; repayOn: number; expiresAt: number }
  | { ok: false; reason: string };
/** The lender seam (sources.lenders). A real lender is a provider behind it, on its own pages, with its own terms. */
export interface Lender {
  id: string;
  name: string;
  simulated: boolean;
  quote(v: LenderInvoiceView, now: number): LenderQuote;
  /** the lender's statement once it is repaid: what it received and the fee it pays us */
  statement(o: { netInr: number; feeInr: number }): { repaidInr: number; ourFeeInr: number };
}

/** A lender's name by id, for screens and the payout instruction. */
export const lenderName = (id: string) => (id === 'sim-lender' ? 'Sample Lender (simulated)' : `Lender ${id}`);

export type EarlyPayStatus = 'requested' | 'offered' | 'refused' | 'expired' | 'declined' | 'accepted' | 'settled';
export interface EarlyPayState {
  requestId: string;
  invoiceId: string;
  lenderId: string;
  status: EarlyPayStatus;
  requestedAt: number;
  requestedBy: string;
  offer?: Extract<EarlyPayEvent, { type: 'EARLYPAY_OFFERED' }>;
  refusal?: string;
  decidedBy?: string;
  decidedAt?: number;
  statement?: { repaidInr: number; ourFeeInr: number; at: number };
}

type Ev = KernelEvent & { ws?: 'live' };
const isEp = (e: Ev): e is Ev & EarlyPayEvent => e.type.startsWith('EARLYPAY_');

/** Every request, by request id, as the log tells it. Live-workspace events are ignored. `paidInvoices` are the
 *  invoices in an approved payment run whose date has passed (payables.ts `paid`). */
export function projectEarlyPay(events: readonly KernelEvent[], now: number, paidInvoices: ReadonlySet<string> = new Set()): Map<string, EarlyPayState> {
  const m = new Map<string, EarlyPayState>();
  const openFor = new Map<string, string>(); // invoice → its open or accepted request
  // a request and the lender's answer are written together and can share a millisecond, then come back in any order:
  // within one millisecond, apply them in the order the flow needs
  const rank: Record<string, number> = { EARLYPAY_REQUESTED: 0, EARLYPAY_OFFERED: 1, EARLYPAY_REFUSED: 1, EARLYPAY_DECIDED: 2, EARLYPAY_STATEMENT: 3 };
  const ordered = (events as readonly Ev[]).filter(isEp).map((e, i) => ({ e, i })).sort((a, b) => a.e.recordedAt - b.e.recordedAt || rank[a.e.type] - rank[b.e.type] || a.i - b.i).map((x) => x.e);
  for (const raw of ordered) {
    if (raw.ws === 'live') continue;
    const e = raw as Ev & EarlyPayEvent;
    if (e.type === 'EARLYPAY_REQUESTED') {
      // Replay expiry at the time of this request, not only after the entire log.
      // Accepted requests continue to hold the invoice, and an offer remains valid
      // at its exact expiry timestamp, just as it does for a decision.
      const heldId = openFor.get(e.invoiceId);
      const held = heldId ? m.get(heldId) : undefined;
      if (held?.status === 'offered' && held.offer && e.recordedAt > held.offer.expiresAt) {
        held.status = 'expired';
        openFor.delete(e.invoiceId);
      }
      if (m.has(e.requestId) || !e.payerConsent || openFor.has(e.invoiceId)) continue;
      m.set(e.requestId, { requestId: e.requestId, invoiceId: e.invoiceId, lenderId: e.lenderId, status: 'requested', requestedAt: e.recordedAt, requestedBy: e.actor });
      openFor.set(e.invoiceId, e.requestId);
      continue;
    }
    const r = m.get(e.requestId);
    if (!r || ('lenderId' in e && e.lenderId !== r.lenderId)) continue;
    if (e.type === 'EARLYPAY_OFFERED') {
      const okNums = [e.netInr, e.advanceInr, e.feeInr].every((x) => Number.isFinite(x) && x >= 0) && Math.abs(e.advanceInr + e.feeInr - e.netInr) < 0.5 && e.expiresAt > e.recordedAt && e.repayOn > e.payOn;
      if (r.status === 'requested' && okNums) Object.assign(r, { status: 'offered', offer: e });
    } else if (e.type === 'EARLYPAY_REFUSED') {
      if (r.status === 'requested') {
        Object.assign(r, { status: 'refused', refusal: e.reason.slice(0, 200) });
        openFor.delete(r.invoiceId);
      }
    } else if (e.type === 'EARLYPAY_DECIDED') {
      if (r.status !== 'offered' || !r.offer || e.recordedAt > r.offer.expiresAt) continue;
      Object.assign(r, { status: e.decision, decidedBy: e.actor, decidedAt: e.recordedAt });
      if (e.decision === 'declined') openFor.delete(r.invoiceId);
    } else if (e.type === 'EARLYPAY_STATEMENT') {
      if (r.status === 'accepted' && paidInvoices.has(r.invoiceId) && !r.statement) r.statement = { repaidInr: e.repaidInr, ourFeeInr: e.ourFeeInr, at: e.recordedAt };
    }
  }
  for (const r of m.values()) {
    if (r.status === 'offered' && r.offer && now > r.offer.expiresAt) {
      r.status = 'expired';
      openFor.delete(r.invoiceId);
    }
    if (r.status === 'accepted' && paidInvoices.has(r.invoiceId)) r.status = 'settled';
  }
  return m;
}

/** The request that holds an invoice (open, accepted or settled), if any. */
export const requestFor = (st: ReadonlyMap<string, EarlyPayState>, invoiceId: string) =>
  [...st.values()].find((r) => r.invoiceId === invoiceId && ['requested', 'offered', 'accepted', 'settled'].includes(r.status));

/** Why an invoice cannot be offered for early payment, or null. */
export function earlyPayBlock(p: Payable, st: ReadonlyMap<string, EarlyPayState>, now: number, ws: Workspace): string | null {
  if (ws !== 'sandbox') return 'Early payment is practice only, in the sandbox: no lender is connected.';
  if (p.paid) return 'already paid';
  if (p.runId) return 'already in a payment run';
  if (p.netInr <= 0) return 'nothing to pay';
  if (p.dueAt - now < EARLYPAY_MIN_DAYS * D) return `due in under ${EARLYPAY_MIN_DAYS} days`;
  if (requestFor(st, p.invoiceId)) return 'already offered to the lender';
  return null;
}

export const lenderInvoiceView = (requestId: string, p: Payable): LenderInvoiceView => ({ requestId, invoiceNumber: p.number, carrier: p.partyId, netInr: p.netInr, dueAt: p.dueAt, auditPassed: true, payerApproved: true });

/** The events for asking a lender: the request and the lender's answer, both simulated. Throws outside the sandbox. */
export function earlyPayRequest(o: { payable: Payable; lender: Lender; requestId: string; now: number; ws: Workspace; st: ReadonlyMap<string, EarlyPayState> }): EarlyPayEvent[] {
  const block = earlyPayBlock(o.payable, o.st, o.now, o.ws);
  if (block) throw new Error(block[0].toUpperCase() + block.slice(1) + (block.endsWith('.') ? '' : '.'));
  if (!o.lender.simulated) throw new Error('Only the simulated lender is available, in the sandbox.');
  const req: EarlyPayEvent = { type: 'EARLYPAY_REQUESTED', requestId: o.requestId, invoiceId: o.payable.invoiceId, lenderId: o.lender.id, payerConsent: true, simulated: true };
  const q = o.lender.quote(lenderInvoiceView(o.requestId, o.payable), o.now);
  const answer: EarlyPayEvent = q.ok
    ? { type: 'EARLYPAY_OFFERED', requestId: o.requestId, lenderId: o.lender.id, netInr: o.payable.netInr, advanceInr: q.advanceInr, feeInr: q.feeInr, days: q.days, payOn: q.payOn, repayOn: q.repayOn, expiresAt: q.expiresAt, simulated: true }
    : { type: 'EARLYPAY_REFUSED', requestId: o.requestId, lenderId: o.lender.id, reason: q.reason, simulated: true };
  return [req, answer];
}

/** Who the payment run pays for each invoice whose early payment was accepted: the lender, on the due date. */
export function lenderPayees(st: ReadonlyMap<string, EarlyPayState>): Map<string, { lenderId: string; requestId: string }> {
  const out = new Map<string, { lenderId: string; requestId: string }>();
  for (const r of st.values()) if (r.status === 'accepted' || r.status === 'settled') out.set(r.invoiceId, { lenderId: r.lenderId, requestId: r.requestId });
  return out;
}
/** Invoices paid by an approved payment run whose date has passed. */
export const paidInvoiceIds = (payables: readonly Payable[], runs: readonly PayRunState[], now: number) => {
  const paid = new Set(payables.filter((p) => p.paid).map((p) => p.invoiceId));
  for (const r of runs) if (r.status === 'approved' && r.payOn <= now) for (const it of r.items) paid.add(it.invoiceId);
  return paid;
};

// ---- each party's part ----
/** The carrier sees its own invoice: what it is paid now, the lender's fee and when. Nothing of the payer's or ours. */
export const carrierView = (r: EarlyPayState) => ({
  status: r.status,
  ...(r.offer ? { paidNowInr: r.offer.advanceInr, lenderFeeInr: r.offer.feeInr, payOn: r.offer.payOn, offerUntil: r.offer.expiresAt } : {}),
  ...(r.refusal ? { refusal: r.refusal } : {}),
});
/** The payer sees whom it repays, how much and when. Not the carrier's fee or ours. */
export const payerView = (r: EarlyPayState) => ({ status: r.status, ...(r.offer && (r.status === 'accepted' || r.status === 'settled') ? { payTo: r.lenderId, repayInr: r.offer.netInr, repayOn: r.offer.repayOn } : {}) });
/** The lender sees the invoice it was shown and its own offer. Not the team's other invoices, margin or our fee. */
export const lenderView = (r: EarlyPayState, shown: LenderInvoiceView) => ({ ...shown, status: r.status, ...(r.offer ? { advanceInr: r.offer.advanceInr, feeInr: r.offer.feeInr } : {}) });
