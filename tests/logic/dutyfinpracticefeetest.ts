import { ok, done } from './_ok';
import { dutyOffer, practiceDutyAssessments, type DutyFinState, type DutyOffer } from '../../src/kernel/dutyfin';
import { practiceDutyFeeRate } from '../../src/kernel/dutyfinpracticerate';

const [assessment, , refused] = practiceDutyAssessments(Date.UTC(2027, 0, 1));
const offer = dutyOffer(assessment) as DutyOffer;
const request = { requestId: 'r', assessmentId: assessment.id, status: 'requested', requestedAt: 1, requestedBy: 'u', offer: { ...offer, amountInr: 100000, feeInr: 2000, termDays: 20 } } satisfies DutyFinState;
const rate = practiceDutyFeeRate(assessment)!;
ok('the full fee including the flat charge is annualised using a 365-day year', Math.abs(rate - offer.feeInr / offer.amountInr * 36500 / offer.termDays) < 1e-10 && rate > offer.annualRatePct);
ok('a requested offer uses its recorded terms even if current terms differ', practiceDutyFeeRate(assessment, request) === 36.5);
ok('a recorded request remains comparable even if the current example is no longer offered', practiceDutyFeeRate({ ...assessment, dutyInr: 1 }, request) === 36.5);
ok('zero fees yield zero and the displayed rate can be rounded to two decimal places', practiceDutyFeeRate(assessment, { ...request, offer: { ...request.offer, feeInr: 0 } }) === 0 && rate.toFixed(2) === '15.98');
ok('a refused unrequested example has no rate', practiceDutyFeeRate(refused) === null);
ok('invalid, unsafe and non-practice inputs cannot produce a rate', practiceDutyFeeRate({ ...assessment, simulated: false } as unknown as typeof assessment, request) === null && practiceDutyFeeRate(assessment, { ...request, offer: { ...request.offer, amountInr: 0 } }) === null && practiceDutyFeeRate(assessment, { ...request, offer: { ...request.offer, feeInr: Infinity } }) === null && practiceDutyFeeRate(assessment, { ...request, offer: { ...request.offer, termDays: 0 } }) === null && practiceDutyFeeRate(assessment, { ...request, offer: { ...request.offer, amountInr: Number.MAX_SAFE_INTEGER } }) === null);
done();
