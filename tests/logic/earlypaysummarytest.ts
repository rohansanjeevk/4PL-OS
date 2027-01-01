// Early-payment operator summary (#1821): recorded simulated requests only; expiry count reused from #1785.
import { ok, done } from './_ok';
import { OTHER_DEFINITIONS, earlyPaySummary } from '../../src/kernel/metrics';

const offer = (netInr: number, feeInr: number) => ({ netInr, advanceInr: netInr - feeInr, feeInr, expiresAt: 0 });
let s = earlyPaySummary([], 0);
ok('no requests: zeroes and no invented rates', s.waiting === 0 && s.finished === 0 && s.settledShare === null && s.medianFeeShare === null);
s = earlyPaySummary([
  { status: 'offered', offer: offer(100000, 2000) },
  { status: 'offered', offer: offer(50000, 500) },
  { status: 'requested' },
  { status: 'accepted', offer: offer(200000, 4000) },
  { status: 'settled', offer: offer(100000, 3000) },
  { status: 'declined', offer: offer(100000, 1000) },
  { status: 'refused' },
  { status: 'expired', offer: offer(0, 0) },
], 1);
ok('waiting, accepted advance and finished share', s.waiting === 2 && s.accepted === 1 && s.acceptedAdvanceInr === 196000 && s.finished === 4 && s.settled === 1 && s.settledShare === 0.25);
ok('expiry count is the supplied #1785 count, not recounted', s.expiringSoon === 1);
ok('median fee share over finished offers with a net', s.medianFeeShare === 0.02);
s = earlyPaySummary([{ status: 'accepted' }, { status: 'settled', offer: offer(100, -5) }], Number.NaN);
ok('missing or bad figures are left out, never invented', s.acceptedAdvanceInr === 0 && s.medianFeeShare === null && s.expiringSoon === 0);
ok('the summary is defined in the catalogue', /simulated lender/.test(OTHER_DEFINITIONS.earlyPaySummary.definition) && /our own fee/.test(OTHER_DEFINITIONS.earlyPaySummary.definition));
done();
