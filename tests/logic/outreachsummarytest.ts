// Carrier-outreach operator summary (#2290): recorded chases only, complete counts.
import { ok, done } from './_ok';
import { OTHER_DEFINITIONS, outreachSummary } from '../../src/kernel/metrics';

const H = 36e5;
let s = outreachSummary([], 100 * H);
ok('no chases: zeroes and no invented times', s.waiting === 0 && s.oldestWaitingH === null && s.medianDraftToSent === null);
s = outreachSummary([
  { status: 'drafted', draftedAt: 90 * H },
  { status: 'drafted', draftedAt: 70 * H },
  { status: 'approved', draftedAt: 80 * H },
  { status: 'sent', draftedAt: 0, sent: { at: 2 * H, alone: false } },
  { status: 'sent', draftedAt: 0, sent: { at: 6 * H, alone: true } },
  { status: 'dismissed', draftedAt: 0 },
], 100 * H);
ok('waiting, oldest wait, approved, sent, alone, dismissed', s.waiting === 2 && s.oldestWaitingH === 30 && s.approvedNotSent === 1 && s.sent === 2 && s.sentAlone === 1 && s.dismissed === 1);
ok('too few sent for a range: no median is shown', s.medianDraftToSent === null);
s = outreachSummary([
  { status: 'drafted', draftedAt: 200 * H },
  { status: 'sent', draftedAt: 10 * H, sent: { at: 0, alone: false } },
], 100 * H);
ok('future or backwards times are left out, never invented', s.waiting === 1 && s.oldestWaitingH === null && s.medianDraftToSent === null);
s = outreachSummary(Array.from({ length: 12 }, (_, i) => ({ status: 'sent' as const, draftedAt: 0, sent: { at: (i + 1) * H, alone: false } })), 100 * H);
ok('median draft to send carries its range and count', s.medianDraftToSent?.hours === 6.5 && s.medianDraftToSent.lo === 3 && s.medianDraftToSent.hi === 11 && s.medianDraftToSent.n === 12);
ok('the summary is defined in the catalogue', /waiting for a person/.test(OTHER_DEFINITIONS.outreachSummary.definition) && /clients are never contacted/.test(OTHER_DEFINITIONS.outreachSummary.definition));
done();
