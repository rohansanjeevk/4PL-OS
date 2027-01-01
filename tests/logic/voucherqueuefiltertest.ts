// The Accounting export voucher queue filter (#1994): needs attention is the vouchers that do not
// balance, by the same meaning the summary counts; the four kinds partition the list.
import { ok, done } from './_ok';
import { exportTotals, filterVouchers, type Voucher, type VoucherKind, type VoucherQueue } from '../../src/kernel/acctexport';

const v = (kind: VoucherKind, number: string, debit: number, credit: number): Voucher => ({
  kind,
  number,
  date: 0,
  party: 'Party',
  reference: number,
  narration: '',
  sourceId: number,
  lines: [
    { ledger: 'Party', debit, credit: 0 },
    { ledger: 'Sales', debit: 0, credit },
  ],
});
// S2 is a rupee out, so it needs attention; every other voucher balances
const rows = [v('sales', 'S1', 100, 100), v('credit', 'C1', 40, 40), v('sales', 'S2', 101, 100), v('purchase', 'P1', 80, 80), v('payment', 'PAY1', 80, 80)];
const numbers = (q: VoucherQueue) => filterVouchers(rows, q).map((x) => x.number).join(',');

ok('all vouchers shows every row in the order given', numbers('all') === 'S1,C1,S2,P1,PAY1');
ok('sales is the sales vouchers only', numbers('sales') === 'S1,S2');
ok('credit notes is the credit-note vouchers only', numbers('credit') === 'C1');
ok('purchase is the purchase vouchers only', numbers('purchase') === 'P1');
ok('payment is the payment vouchers only', numbers('payment') === 'PAY1');
ok('needs attention is the voucher that does not balance', numbers('attention') === 'S2');
ok('needs attention agrees with the summary count', filterVouchers(rows, 'attention').map((x) => x.number).join(',') === exportTotals(rows).unbalanced.join(','));
ok('the four kinds partition the list', (['sales', 'credit', 'purchase', 'payment'] as const).reduce((n, q) => n + filterVouchers(rows, q).length, 0) === rows.length);
ok('the kind queues agree with the summary counts', (['sales', 'credit', 'purchase', 'payment'] as const).every((q) => filterVouchers(rows, q).length === exportTotals(rows).byKind[q]));
ok('a balanced list has an empty needs-attention queue', filterVouchers(rows.filter((x) => x.number !== 'S2'), 'attention').length === 0);
ok('an empty list stays empty in every queue', (['attention', 'sales', 'credit', 'purchase', 'payment', 'all'] as const).every((q) => filterVouchers([], q).length === 0));
done();
