// Claims desk queue filter (#1854): urgent is urgentClaims itself; finished matches the summary meaning.
import { filterClaims, urgentClaims, type ClaimState } from '../../src/kernel/claims';
import { ok, done } from './_ok';

const hour = 3_600_000;
const now = 100 * hour;
const claim = (id: string, status: ClaimState['status'], noticeDue: number | null = null, barDue: number | null = null) =>
  ({ id, status, noticeDue, barDue }) as ClaimState;
const claims = [
  claim('open-late', 'Open', now - hour, now + hour),
  claim('notice', 'Notice given', null, now + 90 * hour),
  claim('filed', 'Filed', null, null),
  claim('settled', 'Settled', now - hour, now - hour),
  claim('rejected', 'Rejected'),
  claim('withdrawn', 'Withdrawn'),
];
const ids = (q: Parameters<typeof filterClaims>[1]) => filterClaims(claims, q, now).map((c) => c.id).join();
ok('all shows every claim in order', ids('all') === 'open-late,notice,filed,settled,rejected,withdrawn');
ok('open is open, notice given and filed', ids('open') === 'open-late,notice,filed');
ok('finished is settled, rejected and withdrawn', ids('finished') === 'settled,rejected,withdrawn');
ok('urgent agrees with urgentClaims', ids('urgent') === urgentClaims(claims, now).map((c) => c.id).join() && ids('urgent') === 'open-late');
ok('open and finished partition the desk', filterClaims(claims, 'open', now).length + filterClaims(claims, 'finished', now).length === claims.length);
ok('an empty desk filters to nothing', filterClaims([], 'finished', now).length === 0);
done();
