// Accounting export (#386): approved client invoices, credit notes, carrier invoices and payment runs turned into
// files an accountant imports, so nothing is keyed in twice. Nothing is sent from the OS: a person downloads the
// file and imports it into Tally, an ERP or the bank's portal themselves.
//
//   vouchers       one per document, in rupees: a sales voucher per approved client invoice (dated when approved),
//                  a credit note per approved credit note, a purchase voucher per approved carrier invoice (dated
//                  on the invoice), and a payment voucher per carrier in each approved payment run (dated on the
//                  run's pay date). Debits equal credits in every voucher; a difference of paise from rounding
//                  goes to the round-off ledger, so a voucher never fails to balance
//   GST            client documents are read through gst.ts `gstSplit` (CGST and SGST or UTGST, or IGST, per SAC
//                  line; one unsplit line for an invoice drafted before #384). Carrier invoices through
//                  `inputTaxSplit`, scaled to the approved amount; reverse charge on a carrier is booked as input
//                  tax against the liability, both in the same voucher
//   TDS            a run item that carries `tdsInr` (#385) is paid net: the carrier is debited the gross, the bank
//                  credited the net and the TDS ledger the deduction. A run without TDS is paid gross
//   files          Tally Prime XML (import data, vouchers), a generic journal CSV (one row per ledger line, with
//                  the GST head, rate and SAC), and a bank bulk-upload CSV for one approved run, in a column
//                  layout per bank that the team can edit. Every file says whether its data is simulated
//   settings       ledger names, the company name in Tally, the team's bank account, each carrier's bank details
//                  and the team's bank layouts: one admin-only event, `ACCT_SETTINGS_SET`, the whole set each time
//   log            each download is an `ACCT_EXPORTED` event: what, which period or run, how many vouchers, the
//                  totals, whether simulated, and a fingerprint of the file
import type { KernelEvent } from './types';
import type { InvoiceState } from './audit';
import type { Ccy } from './orders';
import type { ClientInvoiceState, CreditNoteState } from './billing';
import { gstSplit, inputTaxSplit, type GstParty, type GstSettings, type GstSplit } from './gst';
import { hash } from './ids';

const r2 = (v: number) => Math.round(v * 100) / 100;
const IST = 5.5 * 36e5;

// ---------- settings ----------
export type LedgerKey = 'sales' | 'purchase' | 'outCgst' | 'outSgst' | 'outIgst' | 'outGst' | 'inCgst' | 'inSgst' | 'inIgst' | 'inGst' | 'rcmInput' | 'rcmPayable' | 'tds' | 'bank' | 'roundOff';
export const LEDGER_KEYS: LedgerKey[] = ['sales', 'purchase', 'outCgst', 'outSgst', 'outIgst', 'outGst', 'inCgst', 'inSgst', 'inIgst', 'inGst', 'rcmInput', 'rcmPayable', 'tds', 'bank', 'roundOff'];
export const LEDGER_LABEL: Record<LedgerKey, string> = {
  sales: 'Income from clients',
  purchase: 'Freight bought from carriers',
  outCgst: 'Output CGST',
  outSgst: 'Output SGST or UTGST',
  outIgst: 'Output IGST',
  outGst: 'Output GST, not split (older invoices)',
  inCgst: 'Input CGST',
  inSgst: 'Input SGST or UTGST',
  inIgst: 'Input IGST',
  inGst: 'Input GST, not split (carrier state unknown)',
  rcmInput: 'Input GST under reverse charge',
  rcmPayable: 'GST payable under reverse charge',
  tds: 'TDS payable on contractors (194C)',
  bank: 'Bank account',
  roundOff: 'Round off',
};
export const DEFAULT_LEDGERS: Record<LedgerKey, string> = {
  sales: 'Freight and Logistics Income',
  purchase: 'Freight Charges Paid',
  outCgst: 'Output CGST',
  outSgst: 'Output SGST',
  outIgst: 'Output IGST',
  outGst: 'Output GST',
  inCgst: 'Input CGST',
  inSgst: 'Input SGST',
  inIgst: 'Input IGST',
  inGst: 'Input GST',
  rcmInput: 'Input GST under Reverse Charge',
  rcmPayable: 'GST Payable under Reverse Charge',
  tds: 'TDS Payable 194C',
  bank: 'Bank',
  roundOff: 'Round Off',
};

export type BankField = 'mode' | 'payeeName' | 'account' | 'ifsc' | 'amount' | 'debitAccount' | 'payDate' | 'reference' | 'narration' | 'email' | 'fixed';
export const BANK_FIELD_LABEL: Record<BankField, string> = {
  mode: 'Payment type (NEFT, or RTGS from ₹2,00,000)',
  payeeName: 'Beneficiary name',
  account: 'Beneficiary account number',
  ifsc: 'Beneficiary IFSC',
  amount: 'Amount (₹, net of TDS)',
  debitAccount: 'Our account number',
  payDate: 'Value date (DD/MM/YYYY)',
  reference: 'Reference (run and carrier)',
  narration: 'Remarks (invoice numbers)',
  email: 'Beneficiary email',
  fixed: 'Fixed text',
};
export const BANK_FIELDS = Object.keys(BANK_FIELD_LABEL) as BankField[];
export interface BankColumn {
  header: string;
  field: BankField;
  /** the text written in every row, for a fixed column */
  value?: string;
}
export interface BankPreset {
  id: string;
  name: string;
  columns: BankColumn[];
}
/** Starting layouts. Banks differ; check the column order against your bank's own template before the first upload. */
export const BUILTIN_PRESETS: BankPreset[] = [
  {
    id: 'generic',
    name: 'Generic NEFT and RTGS',
    columns: [
      { header: 'Payment Type', field: 'mode' },
      { header: 'Beneficiary Name', field: 'payeeName' },
      { header: 'Beneficiary Account No', field: 'account' },
      { header: 'IFSC', field: 'ifsc' },
      { header: 'Amount', field: 'amount' },
      { header: 'Debit Account No', field: 'debitAccount' },
      { header: 'Value Date', field: 'payDate' },
      { header: 'Customer Reference', field: 'reference' },
      { header: 'Remarks', field: 'narration' },
      { header: 'Beneficiary Email', field: 'email' },
    ],
  },
  {
    id: 'compact',
    name: 'Short: account, IFSC, name, amount',
    columns: [
      { header: 'Account Number', field: 'account' },
      { header: 'IFSC Code', field: 'ifsc' },
      { header: 'Beneficiary Name', field: 'payeeName' },
      { header: 'Amount', field: 'amount' },
      { header: 'Narration', field: 'reference' },
    ],
  },
];

export interface Payee {
  /** the name on the bank account, when it differs from the carrier's name */
  name?: string;
  account: string;
  ifsc: string;
  email?: string;
}
export interface AcctSettings {
  ledgers: Record<LedgerKey, string>;
  /** a sales ledger per SAC code (e.g. 9967 warehousing), overriding `ledgers.sales` */
  sacSales: Record<string, string>;
  /** a ledger name per client or carrier, keyed `client:<id>` or `carrier:<id>`; the record's name otherwise */
  parties: Record<string, string>;
  /** the company name in Tally; left out of the file when blank, so Tally imports into the open company */
  company?: string;
  /** the account payments leave from, for the bank file */
  bankAccount?: string;
  /** bank details per carrier, for the bank file. Never made up: a carrier without them is listed as missing */
  payees: Record<string, Payee>;
  /** the team's own bank layouts, beside the built-in ones */
  presets: BankPreset[];
}
export const DEFAULT_ACCT: AcctSettings = { ledgers: { ...DEFAULT_LEDGERS }, sacSales: {}, parties: {}, payees: {}, presets: [] };
export type AcctFileKind = 'tally' | 'journal' | 'bank';
export interface AcctExport {
  id: string;
  kind: AcctFileKind;
  from?: number;
  to?: number;
  runId?: string;
  presetId?: string;
  vouchers: number;
  debitInr: number;
  creditInr: number;
  simulated: boolean;
  file: string;
  /** a fingerprint of the file's text, to tell later whether a file in hand is the one downloaded */
  digest: string;
}
export type AcctEvent = { type: 'ACCT_SETTINGS_SET'; settings: AcctSettings } | { type: 'ACCT_EXPORTED'; file: AcctExport };

const text = (v: unknown, max = 120) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : '');
export const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const ACCOUNT_RE = /^\d{9,18}$/;
/** Why a carrier's bank details cannot be used. */
export function payeeErrors(p: Partial<Payee>): string[] {
  const err: string[] = [];
  const acc = (p.account ?? '').replace(/\s+/g, '');
  const ifsc = (p.ifsc ?? '').replace(/\s+/g, '').toUpperCase();
  if (!ACCOUNT_RE.test(acc)) err.push('The account number must be 9 to 18 digits.');
  if (!IFSC_RE.test(ifsc)) err.push('The IFSC must be 11 characters: four letters, a zero, then six letters or digits.');
  if (p.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.email)) err.push('The email address does not look right.');
  return err;
}
function cleanPreset(p: Partial<BankPreset> | undefined): BankPreset | null {
  if (!p || !text(p.id, 40) || !text(p.name, 60) || !Array.isArray(p.columns)) return null;
  const columns = p.columns
    .slice(0, 30)
    .filter((c) => c && BANK_FIELDS.includes(c.field) && text(c.header, 60))
    .map((c) => ({ header: text(c.header, 60), field: c.field, ...(c.field === 'fixed' ? { value: text(c.value, 60) } : {}) }));
  return columns.length ? { id: text(p.id, 40), name: text(p.name, 60), columns } : null;
}
/** Settings as stored: names trimmed, unknown keys dropped, bank details that fail their checks left out. */
export function cleanAcctSettings(s: Partial<AcctSettings> | undefined): AcctSettings {
  const ledgers = { ...DEFAULT_LEDGERS };
  for (const k of LEDGER_KEYS) if (text(s?.ledgers?.[k])) ledgers[k] = text(s?.ledgers?.[k]);
  const map = (m: Record<string, string> | undefined) => Object.fromEntries(Object.entries(m ?? {}).filter(([k, v]) => text(k, 60) && text(v)).map(([k, v]) => [text(k, 60), text(v)]));
  const payees: Record<string, Payee> = {};
  for (const [id, p] of Object.entries(s?.payees ?? {})) {
    if (!p || payeeErrors(p).length) continue;
    payees[text(id, 60)] = { ...(text(p.name) ? { name: text(p.name) } : {}), account: p.account.replace(/\s+/g, ''), ifsc: p.ifsc.replace(/\s+/g, '').toUpperCase(), ...(text(p.email) ? { email: text(p.email) } : {}) };
  }
  const presets = (s?.presets ?? []).map(cleanPreset).filter((p): p is BankPreset => !!p && !BUILTIN_PRESETS.some((b) => b.id === p.id)).slice(0, 20);
  return { ledgers, sacSales: map(s?.sacSales), parties: map(s?.parties), ...(text(s?.company) ? { company: text(s?.company) } : {}), ...(text(s?.bankAccount, 30) ? { bankAccount: text(s?.bankAccount, 30) } : {}), payees, presets };
}
export interface AcctState {
  settings: AcctSettings;
  setBy?: string;
  setAt?: number;
  exports: (AcctExport & { by: string; at: number })[];
}
export function projectAcct(events: KernelEvent[]): AcctState {
  const st: AcctState = { settings: cleanAcctSettings(DEFAULT_ACCT), exports: [] };
  for (const e of events) {
    if (e.type === 'ACCT_SETTINGS_SET') Object.assign(st, { settings: cleanAcctSettings(e.settings), setBy: e.actor, setAt: e.recordedAt });
    else if (e.type === 'ACCT_EXPORTED' && e.file && typeof e.file.id === 'string') st.exports.push({ ...e.file, by: e.actor, at: e.recordedAt });
  }
  st.exports.sort((a, b) => b.at - a.at);
  return st;
}
export const presetsOf = (s: AcctSettings) => [...BUILTIN_PRESETS, ...s.presets];
export const clientLedger = (s: AcctSettings, id: string, name?: string) => s.parties[`client:${id}`] ?? name ?? id;
export const carrierLedger = (s: AcctSettings, id: string, name?: string) => s.parties[`carrier:${id}`] ?? name ?? id;

// ---------- vouchers ----------
export type VoucherKind = 'sales' | 'credit' | 'purchase' | 'payment';
export const VOUCHER_TYPE: Record<VoucherKind, string> = { sales: 'Sales', credit: 'Credit Note', purchase: 'Purchase', payment: 'Payment' };
export type TaxHead = 'CGST' | 'SGST' | 'UTGST' | 'IGST' | 'GST' | 'RCM' | 'TDS';
export interface VoucherLine {
  ledger: string;
  debit: number;
  credit: number;
  /** the party's own line: the client or carrier */
  party?: boolean;
  head?: TaxHead;
  ratePct?: number;
  sac?: string;
}
export interface Voucher {
  kind: VoucherKind;
  number: string;
  date: number;
  party: string;
  reference: string;
  narration: string;
  lines: VoucherLine[];
  /** the document it came from */
  sourceId: string;
}
const dr = (ledger: string, v: number, x: Partial<VoucherLine> = {}): VoucherLine => ({ ledger, debit: r2(v), credit: 0, ...x });
const cr = (ledger: string, v: number, x: Partial<VoucherLine> = {}): VoucherLine => ({ ledger, debit: 0, credit: r2(v), ...x });
export const debits = (v: Voucher) => r2(v.lines.reduce((a, l) => a + l.debit, 0));
export const credits = (v: Voucher) => r2(v.lines.reduce((a, l) => a + l.credit, 0));
export const balanced = (v: Voucher) => Math.abs(debits(v) - credits(v)) < 0.005;
/** Drop empty lines, then put any difference of paise on the round-off ledger, so debits equal credits. */
function settle(v: Voucher, s: AcctSettings): Voucher {
  const lines = v.lines.filter((l) => l.debit > 0.004 || l.credit > 0.004);
  const out = { ...v, lines };
  const diff = r2(debits(out) - credits(out));
  if (diff > 0) lines.push(cr(s.ledgers.roundOff, diff));
  else if (diff < 0) lines.push(dr(s.ledgers.roundOff, -diff));
  return out;
}
/** The tax lines of a client document's split: credited for an invoice, debited for a credit note. */
function outputTaxLines(g: GstSplit, s: AcctSettings, side: typeof dr): VoucherLine[] {
  const out: VoucherLine[] = [];
  for (const l of g.lines) {
    const sales = s.sacSales[l.sac] ?? s.ledgers.sales;
    out.push(side(sales, l.taxableInr, l.sac ? { sac: l.sac } : {}));
    if (g.kind === 'flat') {
      out.push(side(s.ledgers.outGst, l.taxInr, { head: 'GST', ratePct: l.ratePct }));
      continue;
    }
    if (l.reverseCharge) continue; // the client pays it; nothing is collected or owed by us
    if (l.cgstInr) out.push(side(s.ledgers.outCgst, l.cgstInr, { head: 'CGST', ratePct: l.ratePct / 2, sac: l.sac }));
    if (l.sgstInr) out.push(side(s.ledgers.outSgst, l.sgstInr, { head: g.stateHead, ratePct: l.ratePct / 2, sac: l.sac }));
    if (l.igstInr) out.push(side(s.ledgers.outIgst, l.igstInr, { head: 'IGST', ratePct: l.ratePct, sac: l.sac }));
  }
  return out;
}
const rcmNote = (g: GstSplit) => (g.rcmInr > 0 ? ` Reverse charge: the client pays ₹${g.rcmInr.toFixed(2)} of GST itself; not collected.` : '');
const ddmmyyyy = (t: number) => {
  const d = new Date(t + IST);
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
};
/** The date an approved client document counts from: its approval. */
export const docDate = (d: { decidedAt?: number; draftedAt: number }) => d.decidedAt ?? d.draftedAt;

/** A sales voucher for an approved client invoice: the client debited the total, income and output tax credited. */
export function salesVoucher(inv: ClientInvoiceState, s: AcctSettings, clientName?: string): Voucher {
  const g = gstSplit(inv);
  const party = clientLedger(s, inv.clientId, clientName);
  return settle({ kind: 'sales', number: inv.number, date: docDate(inv), party, reference: inv.number, narration: `Client invoice for ${ddmmyyyy(inv.from)} to ${ddmmyyyy(inv.to - 1)}, ${inv.lines.length} line${inv.lines.length === 1 ? '' : 's'}. ${g.note}${rcmNote(g)}`, lines: [dr(party, inv.totalInr, { party: true }), ...outputTaxLines(g, s, cr)], sourceId: inv.id }, s);
}
/** A credit note voucher: income and output tax debited, the client credited the note's total. */
export function creditVoucher(note: CreditNoteState, invoiceNumber: string, s: AcctSettings, clientName?: string): Voucher {
  const g = gstSplit(note);
  const party = clientLedger(s, note.clientId, clientName);
  return settle({ kind: 'credit', number: note.number, date: docDate(note), party, reference: invoiceNumber, narration: `Credit against ${invoiceNumber}: ${note.reason}${rcmNote(g)}`, lines: [...outputTaxLines(g, s, dr), cr(party, note.totalInr, { party: true })], sourceId: note.id }, s);
}
/**
 * A purchase voucher for an approved carrier invoice, at its approved amount in rupees. The billed GST is scaled
 * to the approved amount (an invoice approved after a credit carries less tax), split by the carrier's state,
 * and debited as input tax; the rest is the freight. A reverse-charge carrier adds input tax against the liability.
 */
export function purchaseVoucher(inv: InvoiceState, carrier: (GstParty & { kind?: string }) | undefined, team: GstSettings, s: AcctSettings, toInr: (v: number, ccy: Ccy) => number, carrierName?: string): Voucher {
  const approved = r2(toInr(inv.approvedAmount ?? inv.total, inv.ccy));
  const it = inputTaxSplit(inv, carrier, team, toInr);
  const billed = it.taxableInr + it.billedTaxInr;
  const f = billed > 0 ? approved / billed : 1;
  const tax = r2(it.billedTaxInr * f);
  const party = carrierLedger(s, inv.partyId, carrierName);
  const lines: VoucherLine[] = [dr(s.ledgers.purchase, approved - tax, carrier?.kind === 'warehouse' ? { sac: '9967' } : { sac: '9965' })];
  if (it.kind === 'intra') {
    const c = r2(tax / 2);
    lines.push(dr(s.ledgers.inCgst, c, { head: 'CGST' }), dr(s.ledgers.inSgst, tax - c, { head: 'SGST' }));
  } else if (it.kind === 'inter') lines.push(dr(s.ledgers.inIgst, tax, { head: 'IGST' }));
  else lines.push(dr(s.ledgers.inGst, tax, { head: 'GST' }));
  lines.push(cr(party, approved, { party: true }));
  let note = it.kind === 'unknown' && tax > 0 ? ' GST not split: the carrier’s or the team’s state is not recorded.' : '';
  if (it.reverseCharge && it.rcmInr > 0) {
    const rcm = r2(it.rcmInr * f);
    lines.push(dr(s.ledgers.rcmInput, rcm, { head: 'RCM', ratePct: team.rcmPct }), cr(s.ledgers.rcmPayable, rcm, { head: 'RCM', ratePct: team.rcmPct }));
    note += ` Reverse charge: ₹${rcm.toFixed(2)} of GST payable by us at ${team.rcmPct}%.`;
  }
  const credited = inv.approvedAmount != null && inv.approvedAmount < inv.total - 0.005 ? ` Approved ${inv.approvedAmount.toFixed(2)} of ${inv.total.toFixed(2)} ${inv.ccy} billed.` : '';
  return settle({ kind: 'purchase', number: inv.number, date: inv.date, party, reference: inv.number, narration: `Carrier invoice ${inv.number}${inv.ccy !== 'INR' ? ` in ${inv.ccy}, converted to rupees` : ''}.${credited}${note}`, lines, sourceId: inv.id }, s);
}

/** What a payment voucher needs of a run: the main-branch run, with each item's TDS where #385 fixed one. */
export interface RunForExport {
  id: string;
  number: string;
  payOn: number;
  status: 'draft' | 'approved' | 'void';
  items: { invoiceId: string; amountInr: number; tdsInr?: number }[];
}
export interface PayeeLine {
  partyId: string;
  grossInr: number;
  tdsInr: number;
  netInr: number;
  invoices: string[];
}
/** A run's items grouped by carrier: gross, TDS and net, with the invoice numbers. */
export function runByCarrier(run: RunForExport, invoiceOf: (id: string) => { partyId: string; number: string } | undefined): PayeeLine[] {
  const out = new Map<string, PayeeLine>();
  for (const it of run.items) {
    const inv = invoiceOf(it.invoiceId);
    const partyId = inv?.partyId ?? '?';
    const row = out.get(partyId) ?? { partyId, grossInr: 0, tdsInr: 0, netInr: 0, invoices: [] };
    const tds = Math.max(0, Math.min(it.amountInr, it.tdsInr ?? 0));
    row.grossInr = r2(row.grossInr + it.amountInr);
    row.tdsInr = r2(row.tdsInr + tds);
    row.netInr = r2(row.grossInr - row.tdsInr);
    row.invoices.push(inv?.number ?? it.invoiceId);
    out.set(partyId, row);
  }
  return [...out.values()].sort((a, b) => a.partyId.localeCompare(b.partyId));
}
/** Payment vouchers for an approved run, one per carrier: the carrier debited the gross, the bank the net, TDS the rest. */
export function paymentVouchers(run: RunForExport, invoiceOf: (id: string) => { partyId: string; number: string } | undefined, s: AcctSettings, carrierName: (id: string) => string | undefined): Voucher[] {
  if (run.status !== 'approved') return [];
  return runByCarrier(run, invoiceOf).map((p, i) => {
    const party = carrierLedger(s, p.partyId, carrierName(p.partyId));
    const lines = [dr(party, p.grossInr, { party: true }), cr(s.ledgers.bank, p.netInr)];
    if (p.tdsInr > 0) lines.push(cr(s.ledgers.tds, p.tdsInr, { head: 'TDS' }));
    return settle({ kind: 'payment', number: `${run.number}/${i + 1}`, date: run.payOn, party, reference: p.invoices.join(' '), narration: `Payment run ${run.number}: ${p.invoices.length} invoice${p.invoices.length === 1 ? '' : 's'}${p.tdsInr > 0 ? `, TDS ₹${p.tdsInr.toFixed(2)} deducted` : ''}.`, lines, sourceId: `${run.id}:${p.partyId}` }, s);
  });
}

export interface ExportInput {
  from: number;
  to: number;
  clientInvoices: ClientInvoiceState[];
  carrierInvoices: InvoiceState[];
  runs: RunForExport[];
  settings: AcctSettings;
  team: GstSettings;
  carrierOf: (id: string) => (GstParty & { name?: string; kind?: string }) | undefined;
  clientName: (id: string) => string | undefined;
  toInr: (v: number, ccy: Ccy) => number;
}
/** Every voucher dated in [from, to): approved documents only, oldest first. */
export function buildVouchers(x: ExportInput): Voucher[] {
  const inside = (t: number) => t >= x.from && t < x.to;
  const out: Voucher[] = [];
  for (const inv of x.clientInvoices) {
    // an invoice approved and later voided is left out: reversing it in the books is a person's call
    if (inv.status === 'approved' && inside(docDate(inv))) out.push(salesVoucher(inv, x.settings, x.clientName(inv.clientId)));
    for (const c of inv.credits) if (c.status === 'approved' && inside(docDate(c))) out.push(creditVoucher(c, inv.number, x.settings, x.clientName(c.clientId)));
  }
  for (const inv of x.carrierInvoices) {
    if ((inv.status === 'Approved' || inv.status === 'Exported') && inside(inv.date)) out.push(purchaseVoucher(inv, x.carrierOf(inv.partyId), x.team, x.settings, x.toInr, x.carrierOf(inv.partyId)?.name));
  }
  const byId = new Map(x.carrierInvoices.map((i) => [i.id, i]));
  for (const r of x.runs) if (r.status === 'approved' && inside(r.payOn)) out.push(...paymentVouchers(r, (id) => byId.get(id), x.settings, (id) => x.carrierOf(id)?.name));
  const order: Record<VoucherKind, number> = { sales: 0, credit: 1, purchase: 2, payment: 3 };
  return out.sort((a, b) => a.date - b.date || order[a.kind] - order[b.kind] || a.number.localeCompare(b.number));
}
export interface ExportTotals {
  vouchers: number;
  byKind: Record<VoucherKind, number>;
  debitInr: number;
  creditInr: number;
  /** vouchers whose debits and credits differ: always none, checked before any file is written */
  unbalanced: string[];
}
export function exportTotals(vs: Voucher[]): ExportTotals {
  const byKind: Record<VoucherKind, number> = { sales: 0, credit: 0, purchase: 0, payment: 0 };
  for (const v of vs) byKind[v.kind]++;
  return { vouchers: vs.length, byKind, debitInr: r2(vs.reduce((a, v) => a + debits(v), 0)), creditInr: r2(vs.reduce((a, v) => a + credits(v), 0)), unbalanced: vs.filter((v) => !balanced(v)).map((v) => v.number) };
}

// ---------- files ----------
export interface FileMeta {
  from?: number;
  to?: number;
  simulated: boolean;
  generatedAt: number;
}
const dataWords = (simulated: boolean) => (simulated ? 'SIMULATED (practice workspace, not real transactions; do not import into real books)' : 'live workspace');
const period = (m: FileMeta) => (m.from != null && m.to != null ? `${ddmmyyyy(m.from)} to ${ddmmyyyy(m.to - 1)}` : '');
const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const tallyDate = (t: number) => {
  const d = new Date(t + IST);
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
};
/**
 * Tally Prime XML: an import-data envelope of vouchers. In Tally a debit is a negative amount with
 * ISDEEMEDPOSITIVE Yes and a credit a positive amount with No. A simulated file says so in a comment at the top
 * and in every narration.
 */
export function tallyXml(vs: Voucher[], s: AcctSettings, m: FileMeta): string {
  const out: string[] = ['<?xml version="1.0" encoding="UTF-8"?>', `<!-- 4PL OS accounting export: Tally vouchers${period(m) ? `, ${period(m)}` : ''}. Data: ${dataWords(m.simulated)}. Generated ${new Date(m.generatedAt).toISOString()}. -->`];
  out.push('<ENVELOPE>', ' <HEADER>', '  <TALLYREQUEST>Import Data</TALLYREQUEST>', ' </HEADER>', ' <BODY>', '  <IMPORTDATA>', '   <REQUESTDESC>', '    <REPORTNAME>Vouchers</REPORTNAME>');
  if (s.company) out.push('    <STATICVARIABLES>', `     <SVCURRENTCOMPANY>${xml(s.company)}</SVCURRENTCOMPANY>`, '    </STATICVARIABLES>');
  out.push('   </REQUESTDESC>', '   <REQUESTDATA>');
  for (const v of vs) {
    const type = VOUCHER_TYPE[v.kind];
    out.push('    <TALLYMESSAGE xmlns:UDF="TallyUDF">', `     <VOUCHER VCHTYPE="${type}" ACTION="Create" OBJVIEW="Accounting Voucher View">`);
    out.push(`      <DATE>${tallyDate(v.date)}</DATE>`, `      <VOUCHERTYPENAME>${type}</VOUCHERTYPENAME>`, `      <VOUCHERNUMBER>${xml(v.number)}</VOUCHERNUMBER>`, `      <REFERENCE>${xml(v.reference)}</REFERENCE>`, `      <PARTYLEDGERNAME>${xml(v.party)}</PARTYLEDGERNAME>`, '      <PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW>', `      <NARRATION>${xml((m.simulated ? 'SIMULATED. ' : '') + v.narration)}</NARRATION>`);
    for (const l of v.lines) {
      const debit = l.debit > 0;
      out.push('      <ALLLEDGERENTRIES.LIST>', `       <LEDGERNAME>${xml(l.ledger)}</LEDGERNAME>`, `       <ISDEEMEDPOSITIVE>${debit ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>`, `       <ISPARTYLEDGER>${l.party ? 'Yes' : 'No'}</ISPARTYLEDGER>`, `       <AMOUNT>${debit ? (-l.debit).toFixed(2) : l.credit.toFixed(2)}</AMOUNT>`, '      </ALLLEDGERENTRIES.LIST>');
    }
    out.push('     </VOUCHER>', '    </TALLYMESSAGE>');
  }
  out.push('   </REQUESTDATA>', '  </IMPORTDATA>', ' </BODY>', '</ENVELOPE>', '');
  return out.join('\n');
}
/** A CSV cell: quoted when it holds a comma, quote or line break; text starting like a formula is prefixed so a spreadsheet will not run it. */
export function csvCell(v: string | number): string {
  let s = typeof v === 'number' ? v.toFixed(2) : v;
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const JOURNAL_HEADER = ['Date', 'Voucher type', 'Voucher', 'Ledger', 'Debit', 'Credit', 'GST head', 'GST rate %', 'SAC', 'Reference', 'Narration', 'Data'];
/** The generic journal: one row per ledger line, the first line saying what the file holds and whether it is simulated. */
export function journalCsv(vs: Voucher[], m: FileMeta): string {
  const rows = [`# 4PL OS journal${period(m) ? `, ${period(m)}` : ''}. Data: ${dataWords(m.simulated)}. Amounts in INR. Generated ${new Date(m.generatedAt).toISOString()}.`, JOURNAL_HEADER.join(',')];
  const data = m.simulated ? 'Simulated' : 'Live';
  for (const v of vs)
    for (const l of v.lines)
      rows.push([ddmmyyyy(v.date), VOUCHER_TYPE[v.kind], v.number, l.ledger, l.debit ? l.debit.toFixed(2) : '', l.credit ? l.credit.toFixed(2) : '', l.head ?? '', l.ratePct != null ? String(r2(l.ratePct)) : '', l.sac ?? '', v.reference, v.narration, data].map((c, i) => (i === 4 || i === 5 ? c : csvCell(c))).join(','));
  return rows.join('\n') + '\n';
}

export interface BankFile {
  csv: string;
  rows: number;
  totalInr: number;
  /** carriers in the run with no bank details recorded: their rows have blank account and IFSC */
  missing: string[];
  errors: string[];
}
/**
 * The bank bulk-upload file for one approved run: a row per carrier, paid the net of TDS. Columns follow the
 * preset. A simulated run's file starts with a line saying so, which a bank portal will refuse, as it should.
 */
export function bankCsv(run: RunForExport, invoiceOf: (id: string) => { partyId: string; number: string } | undefined, preset: BankPreset, s: AcctSettings, carrierName: (id: string) => string | undefined, simulated: boolean): BankFile {
  const errors: string[] = [];
  if (run.status !== 'approved') errors.push('Only an approved payment run can go to the bank.');
  if (!preset.columns.length) errors.push('The layout has no columns.');
  if (errors.length) return { csv: '', rows: 0, totalInr: 0, missing: [], errors };
  const lines = runByCarrier(run, invoiceOf).filter((p) => p.netInr > 0);
  const missing: string[] = [];
  const rows = simulated ? [`# SIMULATED payment run ${run.number}: practice data, not real payees. Do not upload to a bank.`] : [];
  rows.push(preset.columns.map((c) => csvCell(c.header)).join(','));
  for (const p of lines) {
    const pay = s.payees[p.partyId];
    if (!pay) missing.push(p.partyId);
    const val = (c: BankColumn): string => {
      switch (c.field) {
        case 'mode':
          return p.netInr >= 200000 ? 'RTGS' : 'NEFT';
        case 'payeeName':
          return pay?.name ?? carrierName(p.partyId) ?? p.partyId;
        case 'account':
          return pay?.account ?? '';
        case 'ifsc':
          return pay?.ifsc ?? '';
        case 'amount':
          return p.netInr.toFixed(2);
        case 'debitAccount':
          return s.bankAccount ?? '';
        case 'payDate':
          return ddmmyyyy(run.payOn);
        case 'reference':
          return `${run.number} ${p.partyId}`.slice(0, 30);
        case 'narration':
          return `Invoices ${p.invoices.join(' ')}`.slice(0, 140);
        case 'email':
          return pay?.email ?? '';
        case 'fixed':
          return c.value ?? '';
      }
    };
    rows.push(preset.columns.map((c) => (c.field === 'amount' ? val(c) : csvCell(val(c)))).join(','));
  }
  return { csv: rows.join('\n') + '\n', rows: lines.length, totalInr: r2(lines.reduce((a, p) => a + p.netInr, 0)), missing, errors };
}

/** File names say what the file is, and a simulated one says so. */
export function fileName(kind: AcctFileKind, m: { from?: number; to?: number; run?: string; simulated: boolean }): string {
  const d = (t: number) => tallyDate(t);
  const base = kind === 'bank' ? `bank-upload-${(m.run ?? 'run').replace(/[^A-Za-z0-9-]/g, '')}` : `${kind === 'tally' ? 'tally-vouchers' : 'journal'}-${m.from != null ? d(m.from) : ''}-${m.to != null ? d(m.to - 1) : ''}`;
  return `${base}${m.simulated ? '-SIMULATED' : ''}.${kind === 'tally' ? 'xml' : 'csv'}`;
}
/** The record of a download, for `ACCT_EXPORTED`. The id is the fingerprint, so logging the same file twice is harmless. */
export function exportRecord(kind: AcctFileKind, content: string, x: { from?: number; to?: number; runId?: string; presetId?: string; vouchers: number; debitInr: number; creditInr: number; simulated: boolean; file: string }): AcctExport {
  const digest = hash(content);
  return { id: `ax_${kind}_${digest}`, kind, ...x, digest };
}
