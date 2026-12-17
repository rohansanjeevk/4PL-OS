// Paying carriers and cash (#124): what is owed to carriers and by clients, when, and the payment runs a
// person approves. Nothing is paid from the page: an approved run is the instruction a finance system or a
// bank connection would carry out.
//
//   payable        an approved carrier invoice: the approved amount, due the invoice date plus the carrier's
//                  payment terms (30 days unless set). A disputed invoice is held in full until a person
//                  approves it, and an invoice still in review is not payable
//   payment run    payables picked by due date, drafted, then approved or voided by an admin. An invoice sits
//                  in at most one live run. Approved, it counts as leaving on the run's pay date
//   receivable     an approved client invoice: its total less approved credit notes (with their GST), due the
//                  approval date plus the client's terms (45 days unless set here or in the client's contract), less receipts recorded
//   ageing         what is outstanding by how far past due: not due, 1 to 30 days, 31 to 60, over 60
//   cash by week   money due out and in for each of the coming weeks, all measured from approved documents.
//                  Freight delivered but not yet invoiced is an estimate with no due date, so it is shown as
//                  one figure beside the weeks and never added to them (rule 10)
import type { KernelEvent } from './types';
import type { InvoiceState } from './audit';
import { conv } from './audit';
import type { ClientInvoiceState } from './billing';
import { weekStart, WEEK } from './allocation';
import { cleanTerms } from './clientcontract';

const D = 864e5;
export const DEFAULT_TERMS = { carrier: 30, client: 45 };

export interface PayRun {
  id: string;
  number: string;
  payOn: number;
  items: { invoiceId: string; amountInr: number }[];
}
export type PayEvent =
  | { type: 'PAY_TERMS_SET'; scope: 'carrier' | 'client'; key: string; days: number }
  | { type: 'PAYRUN_DRAFTED'; run: PayRun }
  | { type: 'PAYRUN_DECIDED'; runId: string; decision: 'approved' | 'void' }
  | { type: 'RECEIPT_RECORDED'; invoiceId: string; amountInr: number; note?: string };
type Ev<T extends PayEvent['type']> = Extract<KernelEvent, { type: T }>;

export interface PayRunState extends PayRun {
  status: 'draft' | 'approved' | 'void';
  totalInr: number;
  draftedBy: string;
  draftedAt: number;
  decidedBy?: string;
  decidedAt?: number;
}
export interface Payable {
  invoiceId: string;
  number: string;
  partyId: string;
  amountInr: number;
  dueAt: number;
  runId?: string; // the live run it sits in
  runStatus?: 'draft' | 'approved';
  payOn?: number;
  paid: boolean; // in an approved run whose pay date has passed
}
export interface Receivable {
  invoiceId: string;
  number: string;
  clientId: string;
  amountInr: number; // total less approved credits
  receivedInr: number;
  outstandingInr: number;
  dueAt: number;
}
export interface PayState {
  terms: { carrier: Record<string, number>; client: Record<string, number> };
  payables: Payable[];
  heldInr: number; // disputed invoices, held in full
  held: number;
  inReview: number; // invoices not yet through audit
  runs: PayRunState[];
  receivables: Receivable[];
}

export function projectPay(events: KernelEvent[], invoices: InvoiceState[], clientInvoices: ClientInvoiceState[], now: number): PayState {
  const terms: PayState['terms'] = { carrier: {}, client: {} };
  const payables = new Map<string, Payable>();
  let heldInr = 0,
    held = 0,
    inReview = 0;
  // terms set here and the payment terms in a client's contract (#126), in the order they were recorded: the later one holds
  for (const e of events) {
    if (e.type === 'PAY_TERMS_SET') {
      if (e.days >= 0 && e.days <= 365) terms[e.scope][e.key] = Math.round(e.days);
    } else if (e.type === 'CLIENT_CONTRACT_SET') {
      const d = e.terms ? cleanTerms(e.terms).paymentDays : undefined;
      if (d != null) terms.client[e.clientId] = d;
    }
  }
  for (const i of invoices) {
    if (i.status === 'Approved' || i.status === 'Exported') {
      const amt = conv(i.approvedAmount ?? i.total, i.ccy, 'INR');
      payables.set(i.id, { invoiceId: i.id, number: i.number, partyId: i.partyId, amountInr: Math.round(amt * 100) / 100, dueAt: i.date + (terms.carrier[i.partyId] ?? DEFAULT_TERMS.carrier) * D, paid: false });
    } else if (i.status === 'Disputed') {
      held++;
      heldInr += conv(i.total, i.ccy, 'INR');
    } else inReview++;
  }
  const runs = new Map<string, PayRunState>();
  const receipts = new Map<string, number>();
  const inRun = new Map<string, string>(); // invoice → live run
  for (const e of events) {
    if (e.type === 'PAYRUN_DRAFTED') {
      const r = (e as Ev<'PAYRUN_DRAFTED'>).run;
      if (runs.has(r.id) || !r.items.length) continue;
      // every item must be a payable not already in a live run, for no more than is owed: checked here, whoever wrote it
      const ok = r.items.every((x) => payables.has(x.invoiceId) && !inRun.has(x.invoiceId) && x.amountInr > 0 && x.amountInr <= payables.get(x.invoiceId)!.amountInr + 0.005) && new Set(r.items.map((x) => x.invoiceId)).size === r.items.length;
      if (!ok) continue;
      runs.set(r.id, { ...r, status: 'draft', totalInr: r.items.reduce((a, x) => a + x.amountInr, 0), draftedBy: e.actor, draftedAt: e.recordedAt });
      for (const x of r.items) inRun.set(x.invoiceId, r.id);
    } else if (e.type === 'PAYRUN_DECIDED') {
      const x = e as Ev<'PAYRUN_DECIDED'>;
      const r = runs.get(x.runId);
      if (!r || r.status !== 'draft') continue;
      Object.assign(r, { status: x.decision, decidedBy: e.actor, decidedAt: e.recordedAt });
      if (x.decision === 'void') for (const it of r.items) inRun.delete(it.invoiceId);
    } else if (e.type === 'RECEIPT_RECORDED') {
      const x = e as Ev<'RECEIPT_RECORDED'>;
      if (x.amountInr > 0) receipts.set(x.invoiceId, (receipts.get(x.invoiceId) ?? 0) + x.amountInr);
    }
  }
  for (const [inv, rid] of inRun) {
    const p = payables.get(inv);
    const r = runs.get(rid)!;
    if (p) Object.assign(p, { runId: rid, runStatus: r.status as 'draft' | 'approved', payOn: r.payOn, paid: r.status === 'approved' && r.payOn <= now });
  }
  const receivables: Receivable[] = [];
  for (const i of clientInvoices) {
    if (i.status !== 'approved') continue;
    const credits = i.credits.filter((c) => c.status === 'approved').reduce((a, c) => a + c.totalInr, 0);
    const amountInr = Math.max(0, Math.round((i.totalInr - credits) * 100) / 100);
    const receivedInr = Math.min(amountInr, receipts.get(i.id) ?? 0);
    receivables.push({ invoiceId: i.id, number: i.number, clientId: i.clientId, amountInr, receivedInr, outstandingInr: Math.round((amountInr - receivedInr) * 100) / 100, dueAt: (i.decidedAt ?? i.draftedAt) + (terms.client[i.clientId] ?? DEFAULT_TERMS.client) * D });
  }
  return { terms, payables: [...payables.values()].sort((a, b) => a.dueAt - b.dueAt), heldInr, held, inReview, runs: [...runs.values()].sort((a, b) => b.draftedAt - a.draftedAt), receivables: receivables.sort((a, b) => a.dueAt - b.dueAt) };
}

/** Payables not in any live run and due on or before `dueBy`: what a new run would pick up. */
export const duePayables = (st: PayState, dueBy: number) => st.payables.filter((p) => !p.runId && p.dueAt <= dueBy);

export interface Ageing {
  notDue: number;
  d30: number;
  d60: number;
  over: number;
  total: number;
}
export function ageing(items: { amountInr: number; dueAt: number }[], now: number): Ageing {
  const a: Ageing = { notDue: 0, d30: 0, d60: 0, over: 0, total: 0 };
  for (const x of items) {
    const late = (now - x.dueAt) / D;
    a[late <= 0 ? 'notDue' : late <= 30 ? 'd30' : late <= 60 ? 'd60' : 'over'] += x.amountInr;
    a.total += x.amountInr;
  }
  return a;
}
/** Payables still to leave: everything not yet paid. */
export const openPayables = (st: PayState) => st.payables.filter((p) => !p.paid);
export const openReceivables = (st: PayState) => st.receivables.filter((r) => r.outstandingInr > 0.005).map((r) => ({ ...r, amountInr: r.outstandingInr }));

export interface CashWeek {
  week: number;
  outInr: number;
  inInr: number;
  netInr: number;
  cumulativeInr: number; // running net from the first week
}
/** Money due out and in over the coming weeks; anything already past due lands in the first week. An approved run moves its invoices to its pay date. */
export function cashByWeek(st: PayState, now: number, weeks = 8): CashWeek[] {
  const first = weekStart(now);
  const out = Array.from({ length: weeks }, (_, i) => ({ week: first + i * WEEK, outInr: 0, inInr: 0, netInr: 0, cumulativeInr: 0 }));
  const slot = (t: number) => Math.max(0, Math.floor((weekStart(t) - first) / WEEK));
  for (const p of openPayables(st)) {
    const i = slot(p.runStatus === 'approved' && p.payOn ? p.payOn : p.dueAt);
    if (i < weeks) out[i].outInr += p.amountInr;
  }
  for (const r of openReceivables(st)) {
    const i = slot(r.dueAt);
    if (i < weeks) out[i].inInr += r.amountInr;
  }
  let run = 0;
  for (const w of out) {
    w.netInr = w.inInr - w.outInr;
    run += w.netInr;
    w.cumulativeInr = run;
  }
  return out;
}
