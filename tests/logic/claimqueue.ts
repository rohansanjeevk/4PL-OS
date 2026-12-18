import { urgentClaims, type ClaimState } from '../../src/kernel/claims';
import { ok, done } from './_ok';

const hour = 3_600_000;
const now = 100 * hour;
function claim(id: string, status: ClaimState['status'], noticeDue: number | null, barDue: number | null) {
  return { id, status, noticeDue, barDue } as ClaimState;
}

const claims = [
  claim('later', 'Open', now + 72 * hour, now + 90 * hour),
  claim('soon', 'Open', now + 72 * hour - 1, now + 90 * hour),
  claim('file', 'Notice given', now - 10 * hour, now + hour),
  claim('late', 'Open', now - hour, now + hour),
  claim('waiting', 'Open', null, null),
  claim('due', 'Open', now, now + hour),
];
const ids = urgentClaims(claims, now).map((c) => c.id);
ok('missed first, then the next outstanding deadline', ids.join() === 'late,due,file,soon');
ok('the projection keeps its original order', claims[0].id === 'later');
ok('the 72-hour boundary moves with the clock', urgentClaims(claims, now + 1).length === 5);
for (const status of ['Filed', 'Settled', 'Rejected', 'Withdrawn'] as const) {
  ok(status + ' has no pending deadline', urgentClaims([claim('done', status, now, now)], now).length === 0);
}
ok('an empty desk has no urgent claims', urgentClaims([], now).length === 0);
done();
