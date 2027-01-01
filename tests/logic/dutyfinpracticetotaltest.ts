import { ok, done } from './_ok';
import { dutyOffer, practiceDutyAssessments, type DutyFinState, type DutyOffer } from '../../src/kernel/dutyfin';
import { practiceDutyShownOffer, practiceDutyTotal } from '../../src/kernel/dutyfinpracticecost';

const current = dutyOffer(practiceDutyAssessments(Date.UTC(2027, 0, 1))[0]) as DutyOffer;
const requested = { requestId: 'r', assessmentId: current.assessmentId, status: 'requested', requestedAt: 1, requestedBy: 'user', offer: { ...current, amountInr: 100000, feeInr: 2500 } } satisfies DutyFinState;
ok('illustrative total includes the full quoted fee', practiceDutyTotal(current) === current.amountInr + current.feeInr);
ok('a request keeps its recorded terms, even if the current example changes or no longer makes an offer', practiceDutyTotal(practiceDutyShownOffer({ refused: 'unavailable now' }, requested) as DutyOffer) === 102500);
ok('an unrequested example uses its current offer', practiceDutyShownOffer(current) === current);
ok('a refused current offer is preserved without a request', 'refused' in practiceDutyShownOffer({ refused: 'below minimum' }));
ok('invalid, non-simulated and unsafe inputs do not produce a total', practiceDutyTotal({ ...current, amountInr: NaN }) === null && practiceDutyTotal({ ...current, feeInr: Infinity }) === null && practiceDutyTotal({ ...current, feeInr: -1 }) === null && practiceDutyTotal({ ...current, amountInr: Number.MAX_SAFE_INTEGER }) === null && practiceDutyTotal({ ...current, simulated: false } as unknown as DutyOffer) === null);
done();
