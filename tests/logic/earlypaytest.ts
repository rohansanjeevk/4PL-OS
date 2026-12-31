// Early payment for carriers with a simulated lender (#515, sandbox part): who may ask, the lender's offer, the
// decision, repayment through the payment run, the lender's statement, and each party seeing only its part.
import { ok, done } from './_ok';
import { carrierView, earlyPayBlock, earlyPayRequest, lenderInvoiceView, lenderPayees, lenderView, paidInvoiceIds, payerView, projectEarlyPay, requestFor, type EarlyPayEvent } from '../../src/kernel/earlypay';
import { simulatedLender, SIM_LENDER_TERMS } from '../../src/kernel/lenders/simulated';
import { roleFor } from '../../src/kernel/roles';
import { sources } from '../../src/kernel/sources';
import { EVENT_FAMILY } from '../../src/kernel/securitypack';
import type { Payable, PayRunState } from '../../src/kernel/payables';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5;
const now = Date.UTC(2026, 11, 22, 10);
const pay = (o: Partial<Payable> = {}): Payable => ({ invoiceId: 'inv1', number: 'CI-1', partyId: 'P1', amountInr: 102_000, taxableInr: 100_000, tdsPct: 2, tdsBasis: 'other', tdsInr: 2_000, netInr: 100_000, dueAt: now + 30 * D, paid: false, ...o });
let n = 0;
const ev = (e: EarlyPayEvent, at = now, extra: Record<string, unknown> = {}) => ({ ...e, id: `e${n++}`, aggregateId: '_earlypay', shipmentId: '_earlypay', occurredAt: at, recordedAt: at, source: 'manual', actor: 'u1', ...extra }) as unknown as KernelEvent;

// the simulated lender's terms
const q = simulatedLender.quote(lenderInvoiceView('r', pay()), now);
ok('the simulated lender offers the net less 1.5% a month pro rata plus ₹250', q.ok && q.feeInr === Math.round((100_000 * 1.5 * 30) / 30 / 100 + 250) && q.advanceInr + q.feeInr === 100_000 && q.days === 30 && q.repayOn === now + 30 * D && q.expiresAt === now + 48 * 3600_000, JSON.stringify(q));
ok('it refuses too soon, too late, too small and too large', [pay({ dueAt: now + 2 * D }), pay({ dueAt: now + 120 * D }), pay({ netInr: 5_000 }), pay({ netInr: 6_000_000 })].every((p) => !simulatedLender.quote(lenderInvoiceView('r', p), now).ok));
ok('its statement repays the net and pays us 20% of its fee', simulatedLender.statement({ netInr: 100_000, feeInr: 1_750 }).ourFeeInr === 350 && SIM_LENDER_TERMS.ourShare === 0.2);

// who may ask
const empty = projectEarlyPay([], now);
ok('an approved, unpaid invoice due in 30 days may be offered in the sandbox', earlyPayBlock(pay(), empty, now, 'sandbox') === null);
ok('not in the live workspace', /sandbox/.test(earlyPayBlock(pay(), empty, now, 'live') ?? ''));
ok('not once paid, in a run, or due within 3 days', !!earlyPayBlock(pay({ paid: true }), empty, now, 'sandbox') && !!earlyPayBlock(pay({ runId: 'pr1' }), empty, now, 'sandbox') && !!earlyPayBlock(pay({ dueAt: now + 2 * D }), empty, now, 'sandbox'));
let threw = false;
try { earlyPayRequest({ payable: pay(), lender: simulatedLender, requestId: 'r1', now, ws: 'live', st: empty }); } catch { threw = true; }
ok('asking in the live workspace throws', threw);

// request, offer and decision
const [req, offer] = earlyPayRequest({ payable: pay(), lender: simulatedLender, requestId: 'r1', now, ws: 'sandbox', st: empty });
ok('asking writes the request, with the payer’s consent, and the lender’s offer, both simulated', req.type === 'EARLYPAY_REQUESTED' && req.payerConsent && req.simulated && offer.type === 'EARLYPAY_OFFERED' && offer.simulated);
const log = [ev(req), ev(offer)];
let st = projectEarlyPay(log, now + 1);
ok('the request shows the offer', st.get('r1')?.status === 'offered' && !!requestFor(st, 'inv1'));
ok('an invoice with an open request cannot be offered again', /already/.test(earlyPayBlock(pay(), st, now, 'sandbox') ?? ''));
ok('a second request for the same invoice is ignored', projectEarlyPay([...log, ev({ ...req, requestId: 'r2' } as EarlyPayEvent)], now).size === 1);
ok('the offer expires after 48 hours', projectEarlyPay(log, now + 49 * 3600_000).get('r1')?.status === 'expired');
const expiresAt = now + 48 * 3600_000;
const retryReq = { ...req, requestId: 'r2' } as EarlyPayEvent;
ok('the offer still holds the invoice at the exact expiry time', projectEarlyPay([...log, ev(retryReq, expiresAt)], expiresAt).size === 1);
ok('acceptance at the exact expiry time remains valid', projectEarlyPay([...log, ev({ type: 'EARLYPAY_DECIDED', requestId: 'r1', decision: 'accepted' }, expiresAt)], expiresAt).get('r1')?.status === 'accepted');
const retryAt = expiresAt + 1;
const [, retryOffer] = earlyPayRequest({ payable: pay(), lender: simulatedLender, requestId: 'r2', now: retryAt, ws: 'sandbox', st: projectEarlyPay(log, retryAt) });
const retried = projectEarlyPay([...log, ev(retryReq, retryAt), ev(retryOffer, retryAt)], retryAt);
ok('a later request and offer survive replay while the old offer stays expired', retried.get('r1')?.status === 'expired' && retried.get('r2')?.status === 'offered' && requestFor(retried, 'inv1')?.requestId === 'r2');
ok('an old lender answer cannot alter a later request', projectEarlyPay([...log, ev(retryReq, retryAt), ev(retryOffer, retryAt), ev({ type: 'EARLYPAY_REFUSED', requestId: 'r1', lenderId: 'sim-lender', reason: 'late', simulated: true }, retryAt + 1)], retryAt + 1).get('r2')?.status === 'offered');
ok('a decision after it expired changes nothing', projectEarlyPay([...log, ev({ type: 'EARLYPAY_DECIDED', requestId: 'r1', decision: 'accepted' }, now + 50 * 3600_000)], now + 50 * 3600_000).get('r1')?.status === 'expired');
const declined = projectEarlyPay([...log, ev({ type: 'EARLYPAY_DECIDED', requestId: 'r1', decision: 'declined' }, now + D)], now + D);
ok('declined frees the invoice to be asked again', declined.get('r1')?.status === 'declined' && earlyPayBlock(pay(), declined, now + D, 'sandbox') === null);
const accepted = [...log, ev({ type: 'EARLYPAY_DECIDED', requestId: 'r1', decision: 'accepted' }, now + D)];
ok('acceptance continues to hold the invoice after offer expiry', projectEarlyPay([...accepted, ev(retryReq, retryAt)], retryAt).size === 1);
st = projectEarlyPay(accepted, now + D);
ok('accepted: the payment run now pays the lender for that invoice', st.get('r1')?.status === 'accepted' && lenderPayees(st).get('inv1')?.lenderId === 'sim-lender');
ok('accepting is admin only', roleFor('EARLYPAY_DECIDED') === 'admin' && roleFor('EARLYPAY_REQUESTED') === 'contributor');

// repayment through the payment run, then the lender's statement
const run: PayRunState = { id: 'pr1', number: 'PAY-1', payOn: now + 30 * D, items: [{ invoiceId: 'inv1', amountInr: 102_000, tdsInr: 2_000 }], status: 'approved', totalInr: 102_000, tdsInr: 2_000, netInr: 100_000, draftedBy: 'a', draftedAt: now };
const paidLater = paidInvoiceIds([pay({ runId: 'pr1', runStatus: 'approved' })], [run], now + 31 * D);
ok('the invoice counts as paid once its approved run’s date has passed', paidLater.has('inv1') && !paidInvoiceIds([pay()], [run], now + 10 * D).has('inv1'));
const stmt = ev({ type: 'EARLYPAY_STATEMENT', requestId: 'r1', lenderId: 'sim-lender', repaidInr: 100_000, ourFeeInr: 350, simulated: true }, now + 31 * D);
ok('a statement before repayment is ignored', !projectEarlyPay([...accepted, stmt], now + 31 * D).get('r1')?.statement);
st = projectEarlyPay([...accepted, stmt], now + 31 * D, paidLater);
ok('repaid: settled, with our fee from the lender’s statement only', st.get('r1')?.status === 'settled' && st.get('r1')?.statement?.ourFeeInr === 350);

// each party's part
const r = st.get('r1')!;
const c = carrierView(r) as Record<string, unknown>;
const p = payerView(r) as Record<string, unknown>;
const l = lenderView(r, lenderInvoiceView('r1', pay())) as Record<string, unknown>;
ok('the carrier sees what it is paid and the lender’s fee, not ours or the payer’s repayment', 'paidNowInr' in c && 'lenderFeeInr' in c && !('ourFeeInr' in c) && !('repayInr' in c) && !JSON.stringify(c).includes('350'));
ok('the payer sees whom it repays and how much, not the fees', p.payTo === 'sim-lender' && p.repayInr === 100_000 && !('lenderFeeInr' in p) && !('feeInr' in p) && !('ourFeeInr' in p));
ok('the lender sees the invoice it was shown and its offer, not our fee or the gross', l.netInr === 100_000 && l.auditPassed === true && !('ourFeeInr' in l) && !('amountInr' in l) && !('tdsInr' in l));

// the live workspace and the seam
ok('events written in the live workspace are ignored', projectEarlyPay([ev(req, now, { ws: 'live' }), ev(offer, now, { ws: 'live' })], now).size === 0);
ok('a malformed offer (advance and fee not adding up to the net) is ignored', projectEarlyPay([ev(req), ev({ ...offer, advanceInr: 1 } as EarlyPayEvent)], now).get('r1')?.status === 'requested');
ok('the seam serves the simulated lender in the sandbox, and no lender live', (await sources.lenders.load('sandbox')).map((x) => x.id).join() === 'sim-lender' && (await sources.lenders.load('live')).length === 0 && sources.lenders.live === false);
ok('every early-payment event has a security-pack family', ['EARLYPAY_REQUESTED', 'EARLYPAY_OFFERED', 'EARLYPAY_REFUSED', 'EARLYPAY_DECIDED', 'EARLYPAY_STATEMENT'].every((t) => (EVENT_FAMILY as Record<string, string>)[t] === 'billing'));
ok('a request and its offer written in the same millisecond apply in order, whichever comes back first', projectEarlyPay([ev(offer), ev(req)], now).get('r1')?.status === 'offered');
done();
