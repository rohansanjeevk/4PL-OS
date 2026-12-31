// Claims-desk operator summary (#1833): recorded claims only; urgent count reused from urgentClaims.
import { ok, done } from './_ok';
import { OTHER_DEFINITIONS, claimsSummary } from '../../src/kernel/metrics';

const D = 864e5;
let s = claimsSummary([], 0);
ok('no claims: zeroes and no invented rates', s.open === 0 && s.finished === 0 && s.settledShare === null && s.recoveredShare === null && s.medianDaysToSettle === null);
s = claimsSummary([
  { status: 'Open', openedAt: 0, amountInr: 100000, recoveredInr: 0 },
  { status: 'Filed', openedAt: 0, amountInr: 50000, recoveredInr: 0 },
  { status: 'Settled', openedAt: 0, settledAt: 10 * D, amountInr: 100000, recoveredInr: 80000 },
  { status: 'Settled', openedAt: 0, settledAt: 20 * D, amountInr: 100000, recoveredInr: 60000 },
  { status: 'Rejected', openedAt: 0, amountInr: 40000, recoveredInr: 0 },
  { status: 'Withdrawn', openedAt: 0, amountInr: Number.NaN, recoveredInr: 0 },
], 1);
ok('open, claimed and recovered totals', s.open === 2 && s.claimedInr === 390000 && s.recoveredInr === 140000);
ok('urgent count is the supplied urgentClaims count, not recounted', s.urgent === 1);
ok('settled share, recovered share and median days', s.finished === 4 && s.settled === 2 && s.settledShare === 0.5 && s.recoveredShare === 0.7 && s.medianDaysToSettle === 15);
s = claimsSummary([{ status: 'Settled', openedAt: 10 * D, settledAt: 0, amountInr: 0, recoveredInr: -5 }], Number.NaN);
ok('missing or bad figures are left out, never invented', s.recoveredInr === 0 && s.recoveredShare === null && s.medianDaysToSettle === null && s.urgent === 0);
ok('the summary is defined in the catalogue', /urgent list/.test(OTHER_DEFINITIONS.claimsSummary.definition) && /not legal advice/.test(OTHER_DEFINITIONS.claimsSummary.definition));
done();
