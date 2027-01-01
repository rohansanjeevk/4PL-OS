// Lane-tender queue filter (#1846): uncovered/due-soon mean what the summary counts.
import { ok, done } from './_ok';
import { filterTenders, type RfqState } from '../../src/kernel/rfq';

const D = 864e5, now = 100 * D;
const t = (id: string, status: RfqState['status'], lanes: string[], bids: string[], dueAt = 105 * D) =>
  ({ id, status, dueAt, lanes: lanes.map((key) => ({ key })), bids: bids.map((laneKey) => ({ laneKey })) }) as unknown as RfqState;
const list = [
  t('due-uncovered', 'open', ['a', 'b'], ['a']),
  t('later-uncovered', 'open', ['a'], [], 120 * D),
  t('past-due-uncovered', 'open', ['a'], [], 99 * D),
  t('covered', 'open', ['a'], ['a']),
  t('awarded', 'awarded', ['a'], []),
  t('cancelled', 'cancelled', ['a'], ['a']),
];
const ids = (q: Parameters<typeof filterTenders>[1], at = now) => filterTenders(list, q, at).map((x) => x.id).join(',');
ok('all keeps every tender in order', ids('all') === 'due-uncovered,later-uncovered,past-due-uncovered,covered,awarded,cancelled');
ok('open is open only', ids('open') === 'due-uncovered,later-uncovered,past-due-uncovered,covered');
ok('uncovered needs an open tender with a lane no bid covers', ids('uncovered') === 'due-uncovered,later-uncovered,past-due-uncovered');
ok('due soon uncovered is within 7 days and not past due', ids('dueSoonUncovered') === 'due-uncovered');
ok('finished is awarded or cancelled', ids('finished') === 'awarded,cancelled');
ok('a bad clock invents no due-soon tenders', ids('dueSoonUncovered', Number.NaN) === '');
ok('no tenders, no queue entries', filterTenders([], 'uncovered', now).length === 0);
done();
