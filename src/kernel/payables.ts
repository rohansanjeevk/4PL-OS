// Paying carriers and cash (#124): what is owed to carriers and by clients, when, and the payment runs a
// person approves. Nothing is paid from the page: an approved run is the instruction a finance system or a
// bank connection would carry out.
//
//   payable        an approved carrier invoice: the approved amount, due the invoice date plus the carrier's
//                  payment terms (30 days unless set). A disputed invoice is held in full until a person
//                  approves it, and an invoice still in review is not payable
//   payment run    payables picked by due date, drafted, then approved or voided by an admin. An invoice sits
//                  in at most one live run. Approved, it counts as leaving on the run's pay date. A run is
//                  checked against what was owed when it was drafted, so a credit settled later (#581) does
//                  not make an approved run vanish: it keeps the amounts it was approved with, and the
//                  difference is money owed back (the paid-over finding, kernel/findings.ts)
//   receivable     an approved client invoice: its total less approved credit notes (with their GST), due the
//                  approval date plus the client's terms (45 days unless set here or in the client's contract), less receipts recorded
//   ageing         what is outstanding by how far past due: not due, 1 to 30 days, 31 to 60, over 60
//   TDS            tax deducted at source from each carrier payment (#385, kernel/tds.ts): a payable shows its
//                  gross, TDS and net; a run fixes each invoice's TDS when drafted. The carrier is paid the net,
//                  and the TDS goes to the government by the 7th of the month after the payment
//   cash by week   money due out and in for each of the coming weeks, all measured from approved documents.
//                  Freight with no approved invoice yet is an estimate with no due date, so it is shown as
//                  one figure beside the weeks and never added to them (rule 10)
import type { KernelEvent } from './types';
import type { InvoiceState } from './audit';
import { conv } from './audit';
import type { ClientInvoiceState } from './billing';
import { weekStart, WEEK } from './allocation';
import { cleanTerms, projectContracts } from './clientcontract';
import { mergedIds } from './mergedids';
import { projectTds, taxableInr, tdsAmount, withholdingRule, fyOf, fyQuarter, type TdsBasis, type TdsState } from './tds';
import type { FamilyId } from './eventfamily';

const D = 864e5;
export const DEFAULT_TERMS = { carrier: 30, client: 45 };

export interface PayRun {
  id: string;
  number: string;
  payOn: number;
  /** gross per invoice; tdsInr and tdsPct fixed when the run is drafted (#385); a run drafted before TDS had none */
  items: { invoiceId: string; amountInr: number; tdsInr?: number; tdsPct?: number }[];
}
export type PayEvent =
  | { type: 'PAY_TERMS_SET'; scope: 'carrier' | 'client'; key: string; days: number }
  | { type: 'PAYRUN_DRAFTED'; run: PayRun }
  | { type: 'PAYRUN_DECIDED'; runId: string; decision: 'approved' | 'void' }
  | { type: 'RECEIPT_RECORDED'; invoiceId: string; amountInr: number; note?: string };

/** Security-pack family of each PayEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const PAY_EVENT_FAMILY: Record<PayEvent['type'], FamilyId> = {
  PAY_TERMS_SET: 'billing',
  PAYRUN_DRAFTED: 'billing',
  PAYRUN_DECIDED: 'billing',
  RECEIPT_RECORDED: 'billing',
};

type Ev<T extends PayEvent['type']> = Extract<KernelEvent, { type: T }>;

export interface PayRunState extends PayRun {
  status: 'draft' | 'approved' | 'void';
  /** gross: what the invoices come to */
  totalInr: number;
  tdsInr: number;
  /** what leaves for the carriers: gross less TDS */
  netInr: number;
  draftedBy: string;
  draftedAt: number;
  decidedBy?: string;
  decidedAt?: number;
}
export interface Payable {
  invoiceId: string;
  number: string;
  partyId: string;
  /** gross: the approved amount in INR */
  amountInr: number;
  /** the part TDS is worked on: gross less its GST */
  taxableInr: number;
  tdsPct: number;
  tdsBasis: TdsBasis;
  tdsInr: number;
  /** what the carrier is paid: gross less TDS */
  netInr: number;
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
  tds: TdsState;
}

/** Payment terms on record, in days, by carrier and by client. */
export function payTerms(events: KernelEvent[]): PayState['terms'] {
  const terms: PayState['terms'] = { carrier: {}, client: {} };
  // terms set here and the payment terms in a client's contract (#126), in the order they were recorded: the later one holds
  for (const e of events) {
    if (e.type === 'PAY_TERMS_SET') {
      if (e.days >= 0 && e.days <= 365) terms[e.scope][e.key] = Math.round(e.days);
    } else if (e.type === 'CLIENT_CONTRACT_SET') {
      const d = e.terms ? cleanTerms(e.terms).paymentDays : undefined;
      if (d != null) terms.client[e.clientId] = d;
    }
  }
  // clients merged into one contract pay on its terms (#744), unless terms were set for them here later
  const ids = mergedIds(events);
  if (!ids.none) {
    const setAt = new Map<string, number>();
    for (const e of events) if (e.type === 'PAY_TERMS_SET' && e.scope === 'client') setAt.set(e.key, e.recordedAt);
    for (const c of projectContracts(events).values())
      if (c.covers && c.terms.paymentDays != null) for (const id of c.covers) if ((setAt.get(id) ?? -Infinity) <= c.at) terms.client[id] = c.terms.paymentDays;
  }
  return terms;
}
export function projectPay(events: KernelEvent[], invoices: InvoiceState[], clientInvoices: ClientInvoiceState[], now: number): PayState {
  // One pass over the log (#1472): terms, TDS, what was owed and the runs each scanned the
  // whole log for the handful of types they read — some six scans of 126,000 events at 10,000
  // shipments. Collect only those types, in log order, and hand each reader its own list:
  // payTerms reads PAY_TERMS_SET, CLIENT_CONTRACT_SET and the merges (MASTER_CHANGE_*);
  // projectTds reads TDS_RATES_SET, CARRIER_TAX_SET and TAX_MARKETS_SET. A reader that learns
  // a new type must have it collected here too (scale1472accrualstest plants each one).
  const termsEv: KernelEvent[] = [];
  const tdsEv: KernelEvent[] = [];
  const owedEv: [number, KernelEvent][] = []; // approvals and disputes, with their place in the log
  const runEv: [number, KernelEvent][] = [];
  const receipts = new Map<string, number>();
  for (let at = 0; at < events.length; at++) {
    const e = events[at];
    if (e.type === 'PAY_TERMS_SET' || e.type === 'CLIENT_CONTRACT_SET' || e.type === 'MASTER_CHANGE_PROPOSED' || e.type === 'MASTER_CHANGE_DECIDED') termsEv.push(e);
    else if (e.type === 'TDS_RATES_SET' || e.type === 'CARRIER_TAX_SET' || e.type === 'TAX_MARKETS_SET') tdsEv.push(e);
    else if (e.type === 'INVOICE_APPROVED' || e.type === 'DISPUTE_SETTLED' || e.type === 'INVOICE_DISPUTED') owedEv.push([at, e]);
    else if (e.type === 'PAYRUN_DRAFTED' || e.type === 'PAYRUN_DECIDED') runEv.push([at, e]);
    else if (e.type === 'RECEIPT_RECORDED') {
      const x = e as Ev<'RECEIPT_RECORDED'>;
      if (x.amountInr > 0) receipts.set(x.invoiceId, (receipts.get(x.invoiceId) ?? 0) + x.amountInr);
    }
  }
  const terms = payTerms(termsEv);
  const payables = new Map<string, Payable>();
  const tds = projectTds(tdsEv);
  let heldInr = 0,
    held = 0,
    inReview = 0;
  for (const i of invoices) {
    if (i.status === 'Approved' || i.status === 'Exported') {
      const amountInr = Math.round(conv(i.approvedAmount ?? i.total, i.ccy, 'INR') * 100) / 100;
      const dueAt = i.date + (terms.carrier[i.partyId] ?? DEFAULT_TERMS.carrier) * D;
      // an estimate at today's details and rates, paid on the due date; a run replaces it with what it fixed
      const rule = withholdingRule(tds, i.partyId, dueAt);
      const taxable = taxableInr(i, amountInr);
      const tdsInr = Math.min(amountInr, tdsAmount(taxable, rule));
      payables.set(i.id, { invoiceId: i.id, number: i.number, partyId: i.partyId, amountInr, taxableInr: taxable, tdsPct: rule.pct, tdsBasis: rule.basis, tdsInr, netInr: Math.round((amountInr - tdsInr) * 100) / 100, dueAt, paid: false });
    } else if (i.status === 'Disputed') {
      held++;
      heldInr += conv(i.total, i.ccy, 'INR');
    } else inReview++;
  }
  const runs = new Map<string, PayRunState>();
  const inRun = new Map<string, string>(); // invoice → live run
  // What was owed on each invoice as the log unfolded (#581): a run is checked against the amount owed when
  // it was drafted, not the amount approved now, so settling a credit after a run was approved cannot make
  // the run vanish. An invoice with no approval or settlement in the log (seeded state) falls back to what
  // is owed now. A dispute after approval changes nothing, as in the audit projection.
  // the invoice index only when an event asks for it: with no approval or run in the log it
  // was built over every invoice and never read
  const invById = owedEv.length || runEv.length ? new Map(invoices.map((i) => [i.id, i])) : new Map<string, InvoiceState>();
  const owedLog = new Map<string, { at: number; owedInr: number | null }[]>();
  const owedState = new Map<string, number | null>();
  const setOwed = (at: number, invoiceId: string, owedInr: number | null) => {
    owedState.set(invoiceId, owedInr);
    owedLog.set(invoiceId, [...(owedLog.get(invoiceId) ?? []), { at, owedInr }]);
  };
  for (const [at, e] of owedEv) {
    if (e.type === 'INVOICE_APPROVED') {
      const x = e as Extract<KernelEvent, { type: 'INVOICE_APPROVED' }>;
      const inv = invById.get(x.invoiceId);
      if (inv) setOwed(at, x.invoiceId, Math.round(conv(x.amount, inv.ccy, 'INR') * 100) / 100);
    } else if (e.type === 'DISPUTE_SETTLED') {
      const x = e as Extract<KernelEvent, { type: 'DISPUTE_SETTLED' }>;
      const inv = invById.get(x.invoiceId);
      if (inv) setOwed(at, x.invoiceId, Math.round(conv(inv.total - x.credit, inv.ccy, 'INR') * 100) / 100);
    } else if (e.type === 'INVOICE_DISPUTED') {
      const x = e as Extract<KernelEvent, { type: 'INVOICE_DISPUTED' }>;
      if (invById.has(x.invoiceId) && owedState.get(x.invoiceId) == null) setOwed(at, x.invoiceId, null);
    }
  }
  const owedAt = (at: number, invoiceId: string): number | null => {
    const log = owedLog.get(invoiceId);
    if (!log) return payables.get(invoiceId)?.amountInr ?? null;
    let owed: number | null = null;
    for (const x of log) if (x.at < at) owed = x.owedInr;
    return owed;
  };
  for (const [at, e] of runEv) {
    if (e.type === 'PAYRUN_DRAFTED') {
      const r = (e as Ev<'PAYRUN_DRAFTED'>).run;
      if (runs.has(r.id) || !r.items.length) continue;
      // every item must be an invoice owed money when the run was drafted, not already in a live run, for no
      // more than was owed then: checked here, whoever wrote it
      const ok =
        r.items.every((x) => {
          const owed = owedAt(at, x.invoiceId);
          return invById.has(x.invoiceId) && owed != null && !inRun.has(x.invoiceId) && x.amountInr > 0 && x.amountInr <= owed + 0.005 && (x.tdsInr == null || (x.tdsInr >= 0 && x.tdsInr <= x.amountInr));
        }) && new Set(r.items.map((x) => x.invoiceId)).size === r.items.length;
      if (!ok) continue;
      const totalInr = r.items.reduce((a, x) => a + x.amountInr, 0);
      const tdsInr = r.items.reduce((a, x) => a + (x.tdsInr ?? 0), 0);
      runs.set(r.id, { ...r, status: 'draft', totalInr, tdsInr, netInr: Math.round((totalInr - tdsInr) * 100) / 100, draftedBy: e.actor, draftedAt: e.recordedAt });
      for (const x of r.items) inRun.set(x.invoiceId, r.id);
    } else if (e.type === 'PAYRUN_DECIDED') {
      const x = e as Ev<'PAYRUN_DECIDED'>;
      const r = runs.get(x.runId);
      if (!r || r.status !== 'draft') continue;
      Object.assign(r, { status: x.decision, decidedBy: e.actor, decidedAt: e.recordedAt });
      if (x.decision === 'void') for (const it of r.items) inRun.delete(it.invoiceId);
    }
  }
  for (const [inv, rid] of inRun) {
    const p = payables.get(inv);
    const r = runs.get(rid)!;
    if (!p) continue;
    Object.assign(p, { runId: rid, runStatus: r.status as 'draft' | 'approved', payOn: r.payOn, paid: r.status === 'approved' && r.payOn <= now });
    // the TDS the run fixed, not today's estimate
    const it = r.items.find((x) => x.invoiceId === inv)!;
    if (it.tdsInr != null) Object.assign(p, { tdsInr: it.tdsInr, tdsPct: it.tdsPct ?? p.tdsPct, netInr: Math.round((it.amountInr - it.tdsInr) * 100) / 100 });
    // an approved run leaves at the amount it was approved with, even if a credit settled since (#581)
    if (r.status === 'approved') Object.assign(p, { amountInr: it.amountInr, netInr: Math.round((it.amountInr - p.tdsInr) * 100) / 100 });
  }
  const receivables: Receivable[] = [];
  for (const i of clientInvoices) {
    if (i.status !== 'approved') continue;
    const credits = i.credits.filter((c) => c.status === 'approved').reduce((a, c) => a + c.totalInr, 0);
    const amountInr = Math.max(0, Math.round((i.totalInr - credits) * 100) / 100);
    const receivedInr = Math.min(amountInr, receipts.get(i.id) ?? 0);
    receivables.push({ invoiceId: i.id, number: i.number, clientId: i.clientId, amountInr, receivedInr, outstandingInr: Math.round((amountInr - receivedInr) * 100) / 100, dueAt: (i.decidedAt ?? i.draftedAt) + (terms.client[i.clientId] ?? DEFAULT_TERMS.client) * D });
  }
  return { terms, payables: [...payables.values()].sort((a, b) => a.dueAt - b.dueAt), heldInr, held, inReview, runs: [...runs.values()].sort((a, b) => b.draftedAt - a.draftedAt), receivables: receivables.sort((a, b) => a.dueAt - b.dueAt), tds };
}

/** A run's items for the payables picked: gross, with each invoice's TDS fixed at the run's pay date (#385). */
export function runItems(st: PayState, picked: Payable[], payOn: number): PayRun['items'] {
  return picked.map((p) => {
    const rule = withholdingRule(st.tds, p.partyId, payOn);
    const tdsInr = Math.min(p.amountInr, tdsAmount(p.taxableInr, rule));
    return { invoiceId: p.invoiceId, amountInr: p.amountInr, tdsInr, tdsPct: rule.pct };
  });
}

export interface TdsSummaryRow {
  partyId: string;
  quarter: 1 | 2 | 3 | 4;
  invoices: number;
  grossInr: number;
  tdsInr: number;
  netInr: number;
  /** the rates applied, e.g. [1] or [0, 2] when a declaration lapsed in the quarter */
  rates: number[];
}
/** TDS deducted per carrier and quarter of a financial year, from approved runs by their pay date: what the accountant files. */
export function tdsSummary(st: PayState, fy: string): TdsSummaryRow[] {
  const out = new Map<string, TdsSummaryRow>();
  for (const r of st.runs) {
    if (r.status !== 'approved' || fyOf(r.payOn) !== fy) continue;
    const q = fyQuarter(r.payOn);
    for (const it of r.items) {
      const p = st.payables.find((x) => x.invoiceId === it.invoiceId);
      if (!p) continue;
      const key = `${p.partyId}|${q}`;
      const row = out.get(key) ?? { partyId: p.partyId, quarter: q, invoices: 0, grossInr: 0, tdsInr: 0, netInr: 0, rates: [] };
      const tds = it.tdsInr ?? 0;
      row.invoices++;
      row.grossInr += it.amountInr;
      row.tdsInr += tds;
      row.netInr += it.amountInr - tds;
      const rate = it.tdsPct ?? 0;
      if (!row.rates.includes(rate)) row.rates.push(rate);
      out.set(key, row);
    }
  }
  return [...out.values()].map((r) => ({ ...r, grossInr: Math.round(r.grossInr * 100) / 100, netInr: Math.round(r.netInr * 100) / 100, rates: r.rates.sort((a, b) => a - b) })).sort((a, b) => a.quarter - b.quarter || a.partyId.localeCompare(b.partyId));
}

const IST = 5.5 * 36e5;
/** When TDS deducted on a payment is due to the government: the 7th of the following month, by the date in India. */
export function tdsDepositDue(payOn: number): number {
  const d = new Date(payOn + IST);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 7) - IST;
}

/** Payables not in any live run and due on or before `dueBy`: what a new run would pick up. */
export const duePayables = (st: PayState, dueBy: number) => st.payables.filter((p) => !p.runId && p.dueAt <= dueBy);

/** The queues the Payment runs list can be filtered to (#1858): a draft still needs an admin’s decision,
 *  approved is the instruction for finance or the bank, and void freed its invoices. Filtering changes
 *  only what is shown; it never approves, voids or pays a run. */
export type PayRunQueue = PayRunState['status'] | 'all';
export function filterPayRuns<T extends { status: PayRunState['status'] }>(runs: readonly T[], queue: PayRunQueue): T[] {
  return queue === 'all' ? [...runs] : runs.filter((r) => r.status === queue);
}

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
  /** to carriers: the net of each payable, gross less TDS */
  outInr: number;
  /** TDS deposited with the government in the week, on the 7th of the month after each payment */
  tdsInr: number;
  inInr: number;
  netInr: number;
  cumulativeInr: number; // running net from the first week
}
/** Money due out and in over the coming weeks; anything already past due lands in the first week. An approved run moves its invoices to its pay date. */
export function cashByWeek(st: PayState, now: number, weeks = 8): CashWeek[] {
  const first = weekStart(now);
  const out = Array.from({ length: weeks }, (_, i) => ({ week: first + i * WEEK, outInr: 0, tdsInr: 0, inInr: 0, netInr: 0, cumulativeInr: 0 }));
  const slot = (t: number) => Math.max(0, Math.floor((weekStart(t) - first) / WEEK));
  for (const p of openPayables(st)) {
    const when = p.runStatus === 'approved' && p.payOn ? p.payOn : p.dueAt;
    const i = slot(when);
    if (i < weeks) out[i].outInr += p.netInr;
    const j = slot(tdsDepositDue(when));
    if (p.tdsInr > 0 && j < weeks) out[j].tdsInr += p.tdsInr;
  }
  // TDS already deducted on payments made, still to be deposited
  for (const p of st.payables) {
    if (!p.paid || !p.payOn || p.tdsInr <= 0) continue;
    const due = tdsDepositDue(p.payOn);
    if (due < now) continue; // deposit date passed: taken as deposited
    const j = slot(due);
    if (j < weeks) out[j].tdsInr += p.tdsInr;
  }
  for (const r of openReceivables(st)) {
    const i = slot(r.dueAt);
    if (i < weeks) out[i].inInr += r.amountInr;
  }
  let run = 0;
  for (const w of out) {
    w.netInr = w.inInr - w.outInr - w.tdsInr;
    run += w.netInr;
    w.cumulativeInr = run;
  }
  return out;
}
