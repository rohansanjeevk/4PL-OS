// Carrier invoices (issue #105): EDIFACT INVOIC, X12 210 and CSV read into plain drafts. Pure. ./ingest.ts
// turns a draft into INVOICE_RECEIVED for the freight audit, where the three-way match and a person decide.
//   INVOIC: BGM+380 number, DTM+137 (or 3) date, CUX+2 currency, NAD+CA or NAD+II who invoices, per LIN group
//           IMD description, MOA+203 line amount, RFF+BM/CN/ON line reference; after UNS, MOA+79 line-item total,
//           MOA+124/176 invoice-level tax (kept as a tax line), MOA+77 (or 86, 39) invoice total. Written from the
//           UN/EDIFACT segment and 5025 code definitions, not a carrier's guide: check against the sender's.
//   210:    B3-02 invoice number, B3-03 shipment id, B3-06 date, B3-07 net amount, B3-11 SCAC, C3-01 currency,
//           L1-04 charge, L1-08 special charge code, L1-12 description, L3-05 total. Amounts in B3-07, L1-04 and
//           L3-05 are X12 type N2: two implied decimals, so 123456 means 1234.56.
//   CSV:    carrier, invoice, date, currency, reference, charge (optional), description, amount; one row a line.
import { parseCsv } from '../../src/kernel/intake';
import { el, tag, type Interchange } from './envelope';

export interface InvoiceDraft {
  message: string;
  carrier: string[];
  number: string;
  date?: { y: number; mo: number; d: number };
  rawDate: string;
  ccy: string;
  lines: { description: string; chargeRaw: string; ref: string; amount: number }[];
  total?: number;
}

const num = (v: string) => (v.trim() === '' || !Number.isFinite(Number(v)) ? NaN : Number(v));
const n2 = (v: string) => num(v) / 100;
const ymd = (v: string) => {
  const m = /^(\d{4})(\d\d)(\d\d)/.exec(v.trim()) ?? /^(\d{4})-(\d\d)-(\d\d)/.exec(v.trim());
  return m ? { y: +m[1], mo: +m[2], d: +m[3] } : undefined;
};

export function invoic(ic: Interchange): InvoiceDraft[] {
  return ic.messages
    .filter((m) => m.type === 'INVOIC')
    .map((msg) => {
      const segs = msg.segs;
      const bgm = segs.find((s) => tag(s) === 'BGM');
      const dtm = segs.find((s) => tag(s) === 'DTM' && (el(s, 1, 0) === '137' || el(s, 1, 0) === '3'));
      const cux = segs.find((s) => tag(s) === 'CUX' && el(s, 1, 0) === '2');
      const nad = segs.find((s) => tag(s) === 'NAD' && el(s, 1) === 'CA') ?? segs.find((s) => tag(s) === 'NAD' && el(s, 1) === 'II');
      const headRef = segs.find((s, i) => tag(s) === 'RFF' && ['BM', 'CN', 'ON'].includes(el(s, 1, 0)) && !segs.slice(0, i).some((x) => tag(x) === 'LIN'));
      const lines: InvoiceDraft['lines'] = [];
      let cur: InvoiceDraft['lines'][number] | null = null;
      let total: number | undefined;
      let lineTotal: number | undefined;
      let tax = 0;
      let afterUns = false;
      for (const s of segs) {
        const t = tag(s);
        if (t === 'LIN') {
          if (cur) lines.push(cur);
          cur = { description: '', chargeRaw: el(s, 3, 0), ref: headRef ? el(headRef, 1, 1) : '', amount: NaN };
        } else if (t === 'UNS') {
          if (cur) lines.push(cur);
          cur = null;
          afterUns = true;
        } else if (cur && t === 'IMD') cur.description = el(s, 3, 3) || el(s, 3, 0);
        else if (cur && t === 'MOA' && el(s, 1, 0) === '203') cur.amount = num(el(s, 1, 1));
        else if (cur && t === 'RFF' && ['BM', 'CN', 'ON', 'AAQ'].includes(el(s, 1, 0))) cur.ref = el(s, 1, 1);
        else if (!cur && t === 'MOA' && el(s, 1, 0) === '79') lineTotal = num(el(s, 1, 1));
        else if (!cur && t === 'MOA' && ['77', '86', '39'].includes(el(s, 1, 0)) && total == null) total = num(el(s, 1, 1));
        // tax given once for the whole invoice (5025: 124 tax amount, 176 total duty/tax/fee), after the lines
        else if (afterUns && t === 'MOA' && ['124', '176'].includes(el(s, 1, 0)) && !tax) tax = num(el(s, 1, 1));
      }
      if (cur) lines.push(cur);
      if (tax) lines.push({ description: 'Tax (invoice level)', chargeRaw: 'TAX', ref: headRef ? el(headRef, 1, 1) : '', amount: tax });
      // compare the lines with the line-item total (MOA+79) when given: it leaves out invoice-level tax and charges
      if (lineTotal != null && Number.isFinite(lineTotal)) total = lineTotal + (tax || 0);
      return {
        message: msg.ref,
        carrier: [nad ? el(nad, 2, 0) : '', ic.sender].filter(Boolean),
        number: bgm ? el(bgm, 2, 0) : '',
        date: dtm ? ymd(el(dtm, 1, 1)) : undefined,
        rawDate: dtm ? el(dtm, 1, 1) : '',
        ccy: cux ? el(cux, 1, 1) : '',
        lines,
        total,
      };
    });
}

export function x12_210(ic: Interchange): InvoiceDraft[] {
  return ic.messages
    .filter((m) => m.type === '210')
    .map((msg) => {
      const segs = msg.segs;
      const b3 = segs.find((s) => tag(s) === 'B3');
      const c3 = segs.find((s) => tag(s) === 'C3');
      const l3 = segs.find((s) => tag(s) === 'L3');
      const shipmentRef = b3 ? el(b3, 3) : '';
      const lines = segs
        .filter((s) => tag(s) === 'L1' && el(s, 4))
        .map((s) => ({ description: el(s, 12), chargeRaw: el(s, 8), ref: shipmentRef, amount: n2(el(s, 4)) }));
      return {
        message: msg.ref,
        carrier: [b3 ? el(b3, 11) : '', ic.sender].filter(Boolean),
        number: b3 ? el(b3, 2) : '',
        date: b3 ? ymd(el(b3, 6)) : undefined,
        rawDate: b3 ? el(b3, 6) : '',
        ccy: c3 ? el(c3, 1) : '', // no C3, no currency: rejected rather than assumed
        lines,
        total: l3 && el(l3, 5) ? n2(el(l3, 5)) : b3 && el(b3, 7) ? n2(el(b3, 7)) : undefined,
      };
    });
}

const COLS = { carrier: ['carrier', 'scac'], number: ['invoice', 'invoice number', 'invoice no'], date: ['date', 'invoice date'], ccy: ['currency', 'ccy'], ref: ['reference', 'ref', 'container', 'bill of lading', 'shipment'], charge: ['charge', 'charge code'], description: ['description'], amount: ['amount'] };
const key = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');

/** A CSV with a header row; null when the header does not look like an invoice. */
export function invoiceCsv(text: string, name: string): InvoiceDraft[] | null {
  const rows = parseCsv(text).filter((r) => r.some((c) => c.trim()));
  if (rows.length < 2) return null;
  const head = rows[0].map(key);
  const col = (k: keyof typeof COLS) => head.findIndex((h) => COLS[k].map(key).includes(h));
  const ix = Object.fromEntries((Object.keys(COLS) as (keyof typeof COLS)[]).map((k) => [k, col(k)])) as Record<keyof typeof COLS, number>;
  if (ix.number < 0 || ix.amount < 0 || ix.carrier < 0 || ix.ccy < 0) return null;
  const by = new Map<string, InvoiceDraft>();
  rows.slice(1).forEach((r, i) => {
    const get = (k: keyof typeof COLS) => (ix[k] >= 0 ? (r[ix[k]] ?? '').trim() : '');
    const id = `${get('carrier')}|${get('number')}`;
    let d = by.get(id);
    if (!d) by.set(id, (d = { message: `${name} row ${i + 2}`, carrier: [get('carrier')], number: get('number'), date: ymd(get('date')), rawDate: get('date'), ccy: get('ccy').toUpperCase(), lines: [] }));
    d.lines.push({ description: get('description'), chargeRaw: get('charge'), ref: get('ref'), amount: num(get('amount').replace(/,/g, '')) });
  });
  return [...by.values()];
}
