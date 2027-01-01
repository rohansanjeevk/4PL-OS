// Brand returns operator summary (#1836): recorded returns only.
import { ok, done } from './_ok';
import { OTHER_DEFINITIONS, brandReturnsSummary } from '../../src/kernel/metrics';

const D = 86400_000;
const r = (status: 'requested' | 'pickup booked' | 'checked in' | 'lost' | 'damaged', extra: object = {}) => ({ status, requestedAt: 0, valueInr: 1000, claimed: false, ...extra });
let s = brandReturnsSummary([]);
ok('no returns: zeroes and no invented rates', s.waitingPickup === 0 && s.checkedIn === 0 && s.gradeAShare === null && s.medianDaysToCheckIn === null);
s = brandReturnsSummary([r('requested'), r('pickup booked'), r('checked in', { checkedInAt: 2 * D, grade: 'A' }), r('checked in', { checkedInAt: 4 * D, grade: 'B' }), r('lost', { valueInr: 2500, claimed: true }), r('damaged', { valueInr: -5 })]);
ok('waiting, booked, checked-in grade and median days', s.waitingPickup === 1 && s.pickupBooked === 1 && s.checkedIn === 2 && s.gradeAShare === 0.5 && s.medianDaysToCheckIn === 3);
ok('lost or damaged value ignores bad values; claims counted', s.lostOrDamaged === 2 && s.lostOrDamagedInr === 2500 && s.claimsOpened === 1);
s = brandReturnsSummary([r('checked in', { checkedInAt: -D, grade: 'A' })]);
ok('check-in before request is not measured', s.medianDaysToCheckIn === null && s.gradeAShare === 1);
ok('the summary is defined in the catalogue', /held refund or replacement/.test(OTHER_DEFINITIONS.brandReturnsSummary.definition));
done();
