// Duty-financing operator summary (#1824): simulated assessments, recorded practice requests only.
import { ok, done } from './_ok';
import { dutyFinSummary, OTHER_DEFINITIONS } from '../../src/kernel/metrics';
import { dutyFinRequest, practiceDutyAssessments, projectDutyFin } from '../../src/kernel/dutyfin';

const rows = practiceDutyAssessments(100 * 864e5);
let s = dutyFinSummary([], new Map());
ok('no assessments: zeroes, nothing invented', s.assessed === 0 && s.withOffer === 0 && s.requested === 0 && s.waiting === 0 && s.noOffer === 0 && s.requestedAmountInr === 0 && s.requestedFeeInr === 0);
s = dutyFinSummary(rows, new Map());
ok('practice rows: two offers wait, the small duty gets none', s.assessed === 3 && s.withOffer === 2 && s.requested === 0 && s.waiting === 2 && s.noOffer === 1);
const ev = dutyFinRequest(rows[0], new Map(), 'sandbox', { byPerson: true, perActionLimitInr: 0 });
const st = projectDutyFin([{ ...ev, id: ev.requestId, recordedAt: 100 * 864e5, actor: 'person-1' } as never]);
s = dutyFinSummary([...rows, rows[0]], st);
ok('a recorded request counts once, at its recorded amount and fee', s.assessed === 3 && s.requested === 1 && s.waiting === 1 && s.requestedAmountInr === ev.amountInr && s.requestedFeeInr === ev.feeInr);
s = dutyFinSummary(rows, new Map([['unknown-assessment', [...st.values()][0]]]));
ok('a request for an assessment not shown is not counted', s.requested === 0 && s.requestedAmountInr === 0);
ok('the summary is defined in the catalogue', /never disagree/.test(OTHER_DEFINITIONS.dutyFinSummary.definition));
done();
