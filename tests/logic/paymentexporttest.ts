// The payment export beside the accounting export (#1594): for the same approved invoices, the rupee amounts are the same to the
// paisa, row by row and in all. The journal is read back from its file, not from the vouchers.
import { ok, done } from './_ok';
import { cleanAcctSettings, DEFAULT_ACCT, journalCsv, purchaseVoucher } from '../../src/kernel/acctexport';
import type { InvoiceState } from '../../src/kernel/audit';
import { DEFAULT_GST, type GstSettings } from '../../src/kernel/gst';
import { paymentCsv } from '../../src/kernel/paymentexport';

const inv = (number: string, ccy: 'INR' | 'USD', lines: [string, number][], approvedAmount?: number): InvoiceState =>
  ({ id: number, partyId: 'VRL', number, date: Date.UTC(2026, 11, 28), ccy, lines: lines.map(([code, amount], n) => ({ n: n + 1, code, description: code, ref: 'S1', amount })), total: +lines.reduce((a, [, v]) => a + v, 0).toFixed(2), approvedAmount, status: 'Approved', matches: [{ shipmentId: 's1' }, { shipmentId: 's1' }, {}] }) as unknown as InvoiceState;
const invoices = [
  inv('A', 'INR', [['BASE', 45000.1]], 45000.1 - 1499.55), // the bill of the report: 43,500.55 was written as 43501
  inv('B', 'INR', [['BASE', 1000.35], ['FUEL', 100.4], ['TAX', 198.14]]),
  inv('C', 'USD', [['BASE', 572.65], ['LOADING', 14.85]], 572.65), // converted: 572.65 × 84.255 = 48,248.62575
  inv('D', 'INR', [['BASE', 0.5]]),
];
const toInr = (v: number, ccy: string) => (ccy === 'USD' ? v * 84.255 : v);
const csv = paymentCsv('EXP-1', invoices, { toInr, carrier: () => 'VRL Logistics', ref: (id) => (id ? '4PL-1' : undefined) });
const rows = csv.split('\n').slice(1).map((r) => r.split(','));
ok('the header is as it was', csv.split('\n')[0] === 'Batch,Carrier,Invoice,Date,Currency,Billed,Approved,INR,Shipments');
ok('the bill of the report', csv.split('\n')[1] === 'EXP-1,VRL Logistics,A,2026-12-28,INR,45000.10,43500.55,43500.55,4PL-1', csv.split('\n')[1]);
ok('a rupee invoice has the same amount approved and in INR', rows.filter((r) => r[4] === 'INR').every((r) => r[6] === r[7]));

const team: GstSettings = { ...DEFAULT_GST, state: '27' };
const settings = cleanAcctSettings(DEFAULT_ACCT);
const journal = journalCsv(invoices.map((i) => purchaseVoucher(i, { state: '27' }, team, settings, toInr, 'VRL Logistics')), { simulated: false, generatedAt: 0 });
const owed = new Map(journal.trim().split('\n').slice(2).map((r) => r.split(',')).filter((r) => r[3] === 'VRL Logistics').map((r) => [r[2], r[5]]));
for (const r of rows) ok(`invoice ${r[2]}: both files say the same`, owed.get(r[2]) === r[7], `payment ${r[7]}, journal ${owed.get(r[2])}`);
const paise = (xs: string[]) => xs.reduce((a, x) => a + Math.round(Number(x) * 100), 0);
ok('and so do their totals', owed.size === 4 && paise(rows.map((r) => r[7])) === paise([...owed.values()]));
const odd = paymentCsv('E', [{ ...invoices[0], number: '=1+1' }], { toInr, carrier: () => 'A, B', ref: () => undefined }).split('\n')[1];
ok('names from documents are quoted and never run as a formula', odd.startsWith(`E,"A, B",'=1+1,`), odd);
done();
