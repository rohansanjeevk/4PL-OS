// Before paying (#1403): every carrier invoice from the moment it arrives, in one of three places.
//
// Nothing here is a second engine. The line-by-line match is audit.ts, the reading is docread.ts and intakedesk.ts, the
// due date is the invoice date plus the terms in payables.ts, and approving, disputing and paying stay where they were.
// This file joins them:
//
//   arrived     a document in Intake was read as an invoice and nothing is missing: it can be checked at one press
//   agrees      every line matches the contract and our own events, nothing is held, and the lines add up to the total
//   doubtful    a line is above or outside the contract, billed twice, or already in dispute: the reason and the amount
//   cannot      something is missing: a field of the document, a shipment, a proof, a rate. It says what
//   decided     a person, or the Finance desk inside its limit, has approved it
//
// One arrival is one row. An invoice read in Intake and the same invoice in the audit share an id (`docInvoiceId`), so
// moving from one to the other never makes two. The same carrier, number and total read again is a copy: listed, not
// counted. `beforePaying` in metrics.ts turns the rows into figures.
import type { StagingItem } from './intake';
import type { StoredReading } from './intakedesk';
import { READ_LABEL, SURE, type ReadKey } from './docread';
import { chargeFromText, conv, money, type Invoice, type InvoiceLine, type InvoiceState, type LegContract } from './audit';
import { FLAGGED } from './dispute';
import { near } from './financeaudit';
import { carbonLines } from './eucarbon';
import { DEFAULT_TERMS } from './payables';
import type { PayCheck } from './metrics';
import type { ShipmentState } from './types';
import type { Ccy } from './orders';
import { PARTIES } from './ref';
import { D, hash } from './ids';

/** The id an invoice read in Intake gets in the audit: the same however often it is entered. */
export const docInvoiceId = (itemId: string) => `I${hash(`doc:${itemId}`).slice(0, 9).toUpperCase()}`;
/** The staged items that are invoices, by document or by email. A person's "reject" takes one out. */
export const isInvoiceItem = (s: StagingItem) => !s.papers && (!!s.extracted?.invoice || (s.extracted?.reading as StoredReading | undefined)?.kind === 'INVOICE' || s.raw?.docKind === 'INVOICE');

const CCYS: readonly string[] = ['INR', 'USD', 'EUR'];
/** The invoice form filled from a staged item, with whatever was read. A field that was not read stays out. */
export function draftOf(s: StagingItem): Partial<Invoice> {
  const x = (s.extracted?.invoice ?? {}) as { number?: unknown; currency?: unknown; total?: unknown; date?: unknown; partyId?: unknown; lines?: { description?: unknown; amount?: unknown }[] };
  const refs = (s.extracted?.references ?? {}) as Record<string, string | undefined>;
  const ref = refs.container ?? refs.mbl ?? refs.mawb ?? refs.lr ?? refs.hbl ?? refs.hawb ?? '';
  const total = Number(x.total);
  // the reader falls back to rupees when it finds no currency; that is a guess, so it is asked for
  const reading = s.extracted?.reading as StoredReading | undefined;
  const ccyRead = CCYS.includes(String(x.currency)) && (!reading || reading.fields.some((f) => f.key === 'currency'));
  const lines: InvoiceLine[] = (Array.isArray(x.lines) ? x.lines : []).map((l, n) => ({ n: n + 1, code: chargeFromText(String(l?.description ?? '')), description: String(l?.description ?? ''), ref, amount: Number(l?.amount) || 0 }));
  return {
    id: docInvoiceId(s.id),
    number: String(x.number ?? '').trim(),
    ...(PARTIES.some((p) => p.id === x.partyId) ? { partyId: String(x.partyId) } : {}),
    ...(typeof x.date === 'number' && Number.isFinite(x.date) ? { date: x.date } : {}),
    ...(ccyRead ? { ccy: x.currency as Ccy } : {}),
    ...(total > 0 ? { total } : {}),
    docRef: s.raw?.filename ?? s.label,
    lines,
  };
}

/** What a staged invoice still lacks before it can be checked. Nothing is filled in for it. */
export function lacking(s: StagingItem): string[] {
  const d = draftOf(s);
  const reading = s.extracted?.reading as StoredReading | undefined;
  const out: string[] = [];
  if (s.extracted?.injectionDetected === true) out.push('a person to read the original: its text gives instructions, and none were followed');
  const need: [ReadKey, boolean, string][] = [
    ['carrier', !d.partyId, 'a carrier on record'],
    ['invoiceNumber', !d.number, 'the invoice number'],
    ['invoiceDate', d.date == null, 'the invoice date'],
    ['currency', !d.ccy, 'the currency'],
    ['total', d.total == null, 'the invoice total'],
  ];
  for (const [key, gone, words] of need) {
    const f = reading?.fields.find((x) => x.key === key);
    if (gone) out.push(words);
    else if (f && !f.edited && (f.verdict === 'disagree' || (f.confidence < SURE && key !== 'total'))) out.push(`a sure reading of ${READ_LABEL[key].toLowerCase()}: “${f.value}” is in doubt`);
  }
  if (!d.lines!.length || d.lines!.some((l) => !(l.amount > 0))) out.push('the charge lines');
  else if (d.total != null) {
    const sum = d.lines!.reduce((a, l) => a + l.amount, 0);
    const ccy = d.ccy ?? 'INR';
    if (Math.abs(sum - d.total) > near(ccy)) out.push(`lines that add up: they come to ${money(sum, ccy)} and the total says ${money(d.total, ccy)}`);
    else {
      const f = reading?.fields.find((x) => x.key === 'total');
      if (f && !f.edited && f.confidence < SURE) out.push(`a sure reading of the total: “${f.value}” is in doubt`);
    }
  }
  if (d.lines!.length && !d.lines![0].ref) out.push('a container, bill of lading, air waybill or LR number');
  return out;
}

export interface PayRow extends PayCheck {
  /** the invoice's id in the audit, before and after it is entered */
  id: string;
  /** set while it is still only in Intake */
  item?: StagingItem;
  invoice?: InvoiceState;
  number: string;
  partyId?: string;
  ccy: Ccy;
  total?: number;
  /** the part in doubt, in the invoice's own currency */
  doubt: number;
  /** why it is in doubt, or what is missing; the first is the one to show */
  why: string[];
  disputedAt?: number;
}
export interface PayCopy {
  item: StagingItem;
  number: string;
  partyId: string;
  /** the invoice it repeats */
  of: string;
}
export interface PayBoard {
  rows: PayRow[];
  copies: PayCopy[];
  /** staged invoices a person put aside */
  rejected: number;
}
export interface PayInput {
  staging: readonly StagingItem[];
  invoices: readonly InvoiceState[];
  /** payment terms per carrier, days */
  terms: Record<string, number>;
  ships: Map<string, ShipmentState>;
  contractFor: (sid: string, seq: number) => LegContract;
}

const copyKey = (x: { partyId?: string; number?: string; total?: number; ccy?: string }) => (x.partyId && x.number && x.total != null && x.ccy ? `${x.partyId}|${x.number.toUpperCase().replace(/[\s-]/g, '')}|${x.total.toFixed(2)}|${x.ccy}` : null);

export function payBoard(inp: PayInput): PayBoard {
  const due = (partyId: string | undefined, date: number | undefined) => (partyId && date != null ? { dueAt: date + (inp.terms[partyId] ?? DEFAULT_TERMS.carrier) * D } : {});
  const items = [...inp.staging].filter(isInvoiceItem).sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  const cameAt = new Map(items.map((s) => [docInvoiceId(s.id), s.createdAt]));
  const open = inp.invoices.filter((i) => i.status === 'Clean' || i.status === 'Review');
  // an EU carbon line the contract does not name is only a question to the carrier, as on the EU carbon tab
  const ask = new Map<string, Map<number, string>>();
  for (const c of carbonLines({ ships: inp.ships, invoices: open, contractFor: inp.contractFor, prices: [] })) if (c.verdict === 'question') ask.set(c.invoiceId, (ask.get(c.invoiceId) ?? new Map()).set(c.n, c.why));

  const rows: PayRow[] = [];
  const known = new Map<string, string>();
  for (const i of inp.invoices) {
    const key = copyKey(i);
    if (key && !known.has(key)) known.set(key, i.id);
    rows.push({ id: i.id, invoice: i, number: i.number, partyId: i.partyId, ccy: i.ccy, total: i.total, totalInr: conv(i.total, i.ccy, 'INR'), arrivedAt: Math.min(cameAt.get(i.id) ?? i.receivedAt, i.receivedAt), ...due(i.partyId, i.date), ...judged(i, ask.get(i.id)) });
  }
  const entered = new Set(inp.invoices.map((i) => i.id));
  const copies: PayCopy[] = [];
  let rejected = 0;
  for (const s of items) {
    const id = docInvoiceId(s.id);
    if (entered.has(id)) continue; // its row is the invoice's
    if (s.status === 'rejected') {
      rejected++;
      continue;
    }
    const d = draftOf(s);
    const key = copyKey(d);
    const first = key ? known.get(key) : undefined;
    if (first) {
      copies.push({ item: s, number: d.number!, partyId: d.partyId!, of: first });
      continue;
    }
    if (key) known.set(key, id);
    const why = lacking(s);
    const ccy = d.ccy ?? 'INR';
    rows.push({ id, item: s, number: d.number!, partyId: d.partyId, ccy, total: d.total, totalInr: d.total != null && d.ccy ? conv(d.total, ccy, 'INR') : null, doubt: 0, doubtInr: 0, arrivedAt: s.createdAt, ...due(d.partyId, d.date), outcome: why.length ? 'cannot' : 'arrived', why });
  }
  // what falls due first comes first; one with no due date yet comes after, oldest first
  rows.sort((a, b) => (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity) || a.arrivedAt - b.arrivedAt || a.id.localeCompare(b.id));
  return { rows, copies, rejected };
}

function judged(i: InvoiceState, ask?: Map<number, string>): Pick<PayRow, 'outcome' | 'why' | 'doubt' | 'doubtInr' | 'disputedAt'> {
  const doubt = (amount: number, why: string[], at?: number) => ({ outcome: 'doubtful' as const, why, doubt: amount, doubtInr: conv(amount, i.ccy, 'INR'), ...(at != null ? { disputedAt: at } : {}) });
  const none = { doubt: 0, doubtInr: 0 };
  if (i.status === 'Approved' || i.status === 'Exported') return { outcome: 'decided', why: [], ...none };
  const say = (m: { description: string; why: string; status?: string; amount?: number; expected?: number }) =>
    m.status === 'over' && m.expected != null ? `${m.description}: billed ${money(m.amount!, i.ccy)}, the contract gives ${money(m.expected, i.ccy)}` : m.status === 'unexpected' ? m.why : `${m.description}: ${m.why}`;
  const flagged = i.matches.filter((m) => FLAGGED.has(m.status) && m.variance > 0);
  if (i.status === 'Disputed' && i.dispute) return doubt(i.dispute.amount, flagged.length ? flagged.map(say) : [i.dispute.note], i.dispute.at);
  if (flagged.length) return doubt(i.overbilled, i.duplicateOf ? [`Invoice number ${i.number} was already received`] : flagged.map(say));
  const why = i.matches.filter((m) => (m.status === 'no-evidence' || m.status === 'unmatched') && !ask?.has(m.n)).map(say);
  for (const [n, text] of ask ?? []) why.push(say({ description: i.lines.find((l) => l.n === n)?.description ?? `Line ${n}`, why: text }));
  const sum = i.lines.reduce((a, l) => a + l.amount, 0);
  if (Math.abs(i.total - sum) > near(i.ccy)) why.push(`The lines come to ${money(sum, i.ccy)} and the total says ${money(i.total, i.ccy)}`);
  why.push(...i.holds);
  if (!why.length && i.status !== 'Clean') why.push('A line needs a person to look at it');
  return why.length ? { outcome: 'cannot', why, ...none } : { outcome: 'agrees', why: [], ...none };
}

/** The arrived rows as invoices to enter in the audit, each under its own fixed id. */
export const toEnter = (rows: readonly PayRow[]): { invoice: Invoice; item: StagingItem }[] => rows.flatMap((r) => (r.outcome === 'arrived' && r.item ? [{ invoice: draftOf(r.item) as Invoice, item: r.item }] : []));
