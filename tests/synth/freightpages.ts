// Invented Indian freight documents. The key is made before rendering; no model or real client data is used.
import { pdfFromPages, type Drawn } from '../../src/kernel/prospectpdfsample';

export type FreightKind = 'freight bill' | 'lorry receipt' | 'shipping line invoice' | 'forwarder invoice' | 'CHA bill' | 'detention bill' | 'demurrage bill' | 'credit note';
export interface TruthRow { description: string; amount: number }
export interface FreightPage { id: string; simulated: true; kind: FreightKind; invoice: string; reference: string; date: string; currency: 'INR'; tax: 'CGST and SGST' | 'IGST' | 'reverse charge' | 'none'; rows: TruthRow[]; total: number; pdf: Uint8Array }
export interface ReadRow { description: string; amount: number }
export interface Result { amountsRight: number; expectedRows: number; missed: number; invented: number; totalsRight: number; pages: number }
const kinds: FreightKind[] = ['freight bill','lorry receipt','shipping line invoice','forwarder invoice','CHA bill','detention bill','demurrage bill','credit note'];
const format = (n: number) => `${n < 0 ? '-' : ''}${Math.abs(n).toFixed(2)}`;

/** Exactly 100 documents, with deterministic invented identifiers, amounts and GST examples. */
export function freightPages(seed = 1370): FreightPage[] {
  if (!Number.isSafeInteger(seed)) throw new Error('Seed must be an integer.');
  let state = seed >>> 0;
  const next = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state; };
  return Array.from({ length: 100 }, (_, i) => {
    const kind = kinds[i % kinds.length], number = String(i + 1).padStart(3, '0'), id = `MADE-UP-${number}`;
    const sign = kind === 'credit note' ? -1 : 1;
    const rows: TruthRow[] = [{ description: 'Freight charges', amount: sign * (10000 + next() % 30000) }, { description: kind === 'CHA bill' ? 'Customs handling' : kind === 'detention bill' ? 'Detention' : kind === 'demurrage bill' ? 'Demurrage' : 'Handling charges', amount: sign * (500 + next() % 2000) }];
    const variant = i % 4;
    if (variant === 0) rows.push({ description: 'CGST', amount: sign * 250 }, { description: 'SGST', amount: sign * 250 });
    if (variant === 1) rows.push({ description: 'IGST', amount: sign * 500 });
    // In the reverse-charge example the recipient, not the carrier, pays tax; no invented tax line.
    const total = rows.reduce((a, b) => a + b.amount, 0);
    const drawn: Drawn[] = [
      { t: `MADE UP - SIMULATED ${kind.toUpperCase()}`, x: 40, y: 45, size: 14 },
      { t: `Fictional carrier ${number}`, x: 40, y: 65, size: 10 },
      { t: `Invoice No: ${id}`, x: 40, y: 91 }, { t: 'Invoice Date: 16 Feb 2027', x: 330, y: 91 },
      { t: `Reference: FAKE-TRIP-${number}`, x: 40, y: 110 }, { t: 'Currency: INR', x: 330, y: 110 },
      { t: 'Description of charges', x: 40, y: 150 }, { t: 'Amount', x: 555, y: 150, right: true },
      ...rows.flatMap((row, j) => [{ t: row.description, x: 40, y: 170 + 18 * j }, { t: format(row.amount), x: 555, y: 170 + 18 * j, right: true }]),
      { t: 'Invoice total', x: 360, y: 170 + 18 * rows.length + 15 }, { t: format(total), x: 555, y: 170 + 18 * rows.length + 15, right: true },
      ...(variant === 2 ? [{ t: 'Reverse charge: tax payable by recipient', x: 40, y: 300 }] : []),
      ...(i % 5 === 0 ? [{ t: 'SIMULATED STAMP', x: 400, y: 340, size: 14 }] : []),
    ];
    return { id, simulated: true, kind, invoice: id, reference: `FAKE-TRIP-${number}`, date: '2027-02-16', currency: 'INR', tax: variant === 0 ? 'CGST and SGST' : variant === 1 ? 'IGST' : variant === 2 ? 'reverse charge' : 'none', rows, total, pdf: pdfFromPages([drawn]) };
  });
}
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** Match each prediction at most once by description and exact signed amount. No inferred or approximate amounts. */
export function scorePage(truth: Pick<FreightPage, 'rows' | 'total'>, rows: ReadRow[], total: number | undefined): Result {
  const used = new Set<number>();
  let right = 0;
  for (const expected of truth.rows) {
    const index = rows.findIndex((row, i) => !used.has(i) && norm(row.description) === norm(expected.description) && Number.isFinite(row.amount) && Math.round(row.amount * 100) === Math.round(expected.amount * 100));
    if (index >= 0) { used.add(index); right++; }
  }
  return { amountsRight: right, expectedRows: truth.rows.length, missed: truth.rows.length - right, invented: rows.length - used.size, totalsRight: total !== undefined && Math.round(total * 100) === Math.round(truth.total * 100) ? 1 : 0, pages: 1 };
}
