// Early payment queue filter (#1850): same waiting/accepted/finished meanings as the summary, same
// 24-hour expiry window as the practice expiry list.
import { ok, done } from './_ok';
import { filterEarlyPay } from '../../src/kernel/earlypayqueue';
import { earlyPaySummary } from '../../src/kernel/metrics';
import type { EarlyPayState, EarlyPayStatus } from '../../src/kernel/earlypay';
import type { Payable } from '../../src/kernel/payables';

const H = 3600_000, now = 100 * H;
const invoice = (id: string, extra: Partial<Payable> = {}): Payable => ({ invoiceId: id, number: id.toUpperCase(), partyId: 'carrier', amountInr: 100, taxableInr: 100, tdsPct: 0, tdsBasis: 'other', tdsInr: 0, netInr: 100, dueAt: 200 * H, paid: false, ...extra });
const req = (invoiceId: string, status: EarlyPayStatus, expiresAt = 112 * H): EarlyPayState => ({
  requestId: `r-${invoiceId}`, invoiceId, lenderId: 'sim-lender', status, requestedAt: 90 * H, requestedBy: 'u',
  ...(status === 'offered' || status === 'accepted' || status === 'settled' || status === 'declined' || status === 'expired'
    ? { offer: { type: 'EARLYPAY_OFFERED' as const, requestId: `r-${invoiceId}`, lenderId: 'sim-lender', netInr: 100, advanceInr: 98, feeInr: 2, days: 10, payOn: 101 * H, repayOn: 200 * H, expiresAt, simulated: true as const } }
    : {}),
});
const invoices = [invoice('a'), invoice('b'), invoice('c'), invoice('d'), invoice('e'), invoice('f'), invoice('g'), invoice('h', { runId: 'run-1' }), invoice('i')];
const requests = new Map<string, EarlyPayState>([
  ['r-a', req('a', 'offered', 124 * H)], // expiring at the 24-hour boundary
  ['r-b', req('b', 'offered', 125 * H)], // waiting, not expiring soon
  ['r-c', req('c', 'accepted')],
  ['r-d', req('d', 'declined')],
  ['r-e', req('e', 'settled')],
  ['r-f', req('f', 'refused')],
  ['r-h', req('h', 'offered', 101 * H)], // in a payment run: not in the expiry queue
  ['r-i', req('i', 'requested')],
]);
const ids = (q: Parameters<typeof filterEarlyPay>[2], at = now) => filterEarlyPay(invoices, requests, q, at).map((p) => p.invoiceId).join(',');

ok('all keeps every invoice in order, asked or not', ids('all') === 'a,b,c,d,e,f,g,h,i');
ok('waiting keeps only offers still standing', ids('waiting') === 'a,b,h');
ok('expiring within 24 hours includes the boundary and leaves out invoices in a payment run', ids('expiringSoon') === 'a');
ok('accepted keeps only accepted awaiting repayment', ids('accepted') === 'c');
ok('finished keeps declined, settled and refused', ids('finished') === 'd,e,f');
const sum = earlyPaySummary(requests.values(), filterEarlyPay(invoices, requests, 'expiringSoon', now).length);
ok('the queue counts agree with the summary counts', filterEarlyPay(invoices, requests, 'waiting', now).length === sum.waiting
  && filterEarlyPay(invoices, requests, 'accepted', now).length === sum.accepted
  && filterEarlyPay(invoices, requests, 'finished', now).length === sum.finished && sum.expiringSoon === 1);
ok('an unknown clock shows none of the expiry queue rather than guessing', ids('expiringSoon', NaN) === '');
ok('no requests, no queue entries', filterEarlyPay(invoices, new Map(), 'waiting', now).length === 0);
done();
