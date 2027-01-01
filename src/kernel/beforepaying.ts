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
import { chargeFromText, conv, money, totalGap, type Invoice, type InvoiceLine, type InvoiceState, type LegContract } from './audit';
import { FLAGGED } from './dispute';
import { carbonQuestions } from './eucarbon';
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
    if (totalGap(d.total, d.lines!, ccy) != null) out.push(`lines that add up: they come to ${money(sum, ccy)} and the total says ${money(d.total, ccy)}`);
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

/** The same carrier, number and total, however the number was spaced or cased. A number already
 *  plain capitals and digits is kept as it stands; anything else goes the long way (#1472). */
const copyKey = (x: { partyId?: string; number?: string; total?: number; ccy?: string }) => {
  if (!x.partyId || !x.number || x.total == null || !x.ccy) return null;
  let plain = true;
  for (let i = 0; i < x.number.length; i++) {
    const c = x.number.charCodeAt(i);
    if (c <= 32 || c === 45 || (c >= 97 && c <= 122) || c > 127) {
      plain = false;
      break;
    }
  }
  return `${x.partyId}|${plain ? x.number : x.number.toUpperCase().replace(/[\s-]/g, '')}|${x.total.toFixed(2)}|${x.ccy}`;
};

export function payBoard(inp: PayInput): PayBoard {
  const due = (partyId: string | undefined, date: number | undefined) => (partyId && date != null ? { dueAt: date + (inp.terms[partyId] ?? DEFAULT_TERMS.carrier) * D } : {});
  const items = [...inp.staging].filter(isInvoiceItem).sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  const itemIds = items.map((s) => docInvoiceId(s.id));
  const cameAt = new Map(items.map((s, n) => [itemIds[n], s.createdAt]));
  const open = inp.invoices.filter((i) => i.status === 'Clean' || i.status === 'Review');
  // an EU carbon line the contract does not name is only a question to the carrier, as on the EU carbon tab
  const ask = new Map<string, Map<number, string>>();
  for (const c of carbonQuestions({ ships: inp.ships, invoices: open, prices: [] })) ask.set(c.invoiceId, (ask.get(c.invoiceId) ?? new Map()).set(c.n, c.why));
  // the same amount in the same currency is written once a board, not once a line (#1472);
  // nothing outlives the board, and -0 is written differently from 0, so it keeps its own word
  const words = new Map<string, string>();
  const word = (v: number, ccy: Ccy) => {
    const key = `${ccy}|${Object.is(v, -0) ? '-0' : v}`;
    let w = words.get(key);
    if (w == null) words.set(key, (w = money(v, ccy)));
    return w;
  };

  const rows: PayRow[] = [];
  const entered = new Set<string>();
  for (const i of inp.invoices) {
    entered.add(i.id);
    rows.push({ id: i.id, invoice: i, number: i.number, partyId: i.partyId, ccy: i.ccy, total: i.total, totalInr: conv(i.total, i.ccy, 'INR'), arrivedAt: Math.min(cameAt.get(i.id) ?? i.receivedAt, i.receivedAt), ...due(i.partyId, i.date), ...judged(i, ask.get(i.id), word) });
  }
  // A copy key is only ever looked up for a staged invoice that is not entered or put aside, and
  // a copy shares its carrier, so keys are worked out for those carriers' invoices only — at
  // 10,000 shipments keying every invoice was the board's largest cost (#1472).
  const drafts = items.map((s, n) => (entered.has(itemIds[n]) || s.status === 'rejected' ? undefined : draftOf(s)));
  const carriers = new Set<string>();
  for (const d of drafts) if (d && copyKey(d)) carriers.add(d.partyId!);
  const known = new Map<string, string>();
  if (carriers.size)
    for (const i of inp.invoices) {
      if (!carriers.has(i.partyId)) continue;
      const key = copyKey(i);
      if (key && !known.has(key)) known.set(key, i.id);
    }
  const copies: PayCopy[] = [];
  let rejected = 0;
  for (let n = 0; n < items.length; n++) {
    const s = items[n];
    const id = itemIds[n];
    if (entered.has(id)) continue; // its row is the invoice's
    if (s.status === 'rejected') {
      rejected++;
      continue;
    }
    const d = drafts[n]!;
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

type Word = (v: number, ccy: Ccy) => string;
const say = (word: Word, ccy: Ccy, m: { description: string; why: string; status?: string; amount?: number; expected?: number }) =>
  m.status === 'over' && m.expected != null ? `${m.description}: billed ${word(m.amount!, ccy)}, the contract gives ${word(m.expected, ccy)}` : m.status === 'unexpected' ? m.why : `${m.description}: ${m.why}`;

function judged(i: InvoiceState, ask: Map<number, string> | undefined, word: Word): Pick<PayRow, 'outcome' | 'why' | 'doubt' | 'doubtInr' | 'disputedAt'> {
  const doubt = (amount: number, why: string[], at?: number) => ({ outcome: 'doubtful' as const, why, doubt: amount, doubtInr: conv(amount, i.ccy, 'INR'), ...(at != null ? { disputedAt: at } : {}) });
  const none = { doubt: 0, doubtInr: 0 };
  if (i.status === 'Approved' || i.status === 'Exported') return { outcome: 'decided', why: [], ...none };
  // one walk over the lines: what is flagged, and what cannot be checked, in line order (#1472)
  const flagged: typeof i.matches = [];
  const missing: typeof i.matches = [];
  for (const m of i.matches) {
    if (FLAGGED.has(m.status) && m.variance > 0) flagged.push(m);
    if ((m.status === 'no-evidence' || m.status === 'unmatched') && !ask?.has(m.n)) missing.push(m);
  }
  if (i.status === 'Disputed' && i.dispute) return doubt(i.dispute.amount, flagged.length ? flagged.map((m) => say(word, i.ccy, m)) : [i.dispute.note], i.dispute.at);
  if (flagged.length) return doubt(i.overbilled, i.duplicateOf ? [`Invoice number ${i.number} was already received`] : flagged.map((m) => say(word, i.ccy, m)));
  const why = missing.map((m) => say(word, i.ccy, m));
  if (ask?.size) {
    const described = new Map<number, string>();
    for (const l of i.lines) if (!described.has(l.n)) described.set(l.n, l.description);
    for (const [n, text] of ask) why.push(say(word, i.ccy, { description: described.get(n) ?? `Line ${n}`, why: text }));
  }
  for (const h of i.holds) why.push(h);
  if (!why.length && i.status !== 'Clean') why.push('A line needs a person to look at it');
  return why.length ? { outcome: 'cannot', why, ...none } : { outcome: 'agrees', why: [], ...none };
}

/** The arrived rows as invoices to enter in the audit, each under its own fixed id. */
export const toEnter = (rows: readonly PayRow[]): { invoice: Invoice; item: StagingItem }[] => rows.flatMap((r) => (r.outcome === 'arrived' && r.item ? [{ invoice: draftOf(r.item) as Invoice, item: r.item }] : []));

export type PayQueue = 'attention' | 'pastdue' | 'duesoon' | 'later' | 'nodue' | 'all';

/** Queue filter for the waiting invoice rows, by the same outcome and due day each row states: needs attention is
 *  in doubt, cannot be checked, or past due; due within a week is the row's own amber meaning (a week or less
 *  left, counted in whole days up). Past due, due within a week, due later and no due date partition the waiting
 *  rows; a decided invoice is in no queue but all. */
export function filterPayRows<T extends { outcome: PayRow['outcome']; dueAt?: number }>(rows: readonly T[], queue: PayQueue, now: number): T[] {
  if (queue === 'all') return [...rows];
  const waiting = rows.filter((r) => r.outcome !== 'decided');
  if (queue === 'attention') return waiting.filter((r) => r.outcome === 'doubtful' || r.outcome === 'cannot' || (r.dueAt != null && r.dueAt < now));
  if (queue === 'nodue') return waiting.filter((r) => r.dueAt == null);
  if (queue === 'pastdue') return waiting.filter((r) => r.dueAt != null && r.dueAt < now);
  if (queue === 'duesoon') return waiting.filter((r) => r.dueAt != null && r.dueAt >= now && Math.ceil((r.dueAt - now) / D) <= 7);
  return waiting.filter((r) => r.dueAt != null && Math.ceil((r.dueAt - now) / D) > 7);
}
