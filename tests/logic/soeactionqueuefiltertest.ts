// The S&OE short-term actions queue filter (#1988): needs attention is still open past its due day, by the
// same status and due day each row states; an action due today is not yet past due.
import { ok, done } from './_ok';
import { filterSoeActions, type SoeAction, type SoeActionQueue } from '../../src/kernel/soe';

const D = 864e5;
const now = Date.UTC(2026, 11, 22, 10); // Tuesday 22 Dec 2026
const act = (id: string, status: SoeAction['status'], dueAt: number): SoeAction => ({ id, week: '2026-12-21', kind: 'spot', title: id, owner: 'Planning', dueAt, status });
const rows = [
  act('late', 'open', now - 2 * D),
  act('today', 'open', Date.UTC(2026, 11, 22)),
  act('later', 'open', now + 2 * D),
  act('done-late', 'done', now - 3 * D),
  act('dropped', 'dropped', now - D),
];
const ids = (q: SoeActionQueue) => filterSoeActions(rows, q, now).map((a) => a.id).join(',');

ok('all actions shows every row', ids('all') === 'late,today,later,done-late,dropped');
ok('needs attention is open and past its due day', ids('attention') === 'late');
ok('an action due today is not yet past due', !ids('attention').includes('today'));
ok('open is every action still open, attention included', ids('open') === 'late,today,later');
ok('finished is done or dropped, however late they were', ids('finished') === 'done-late,dropped');
ok('open and finished partition the list', ids('open').split(',').length + ids('finished').split(',').length === rows.length);
ok('an empty list stays empty in every queue', (['attention', 'open', 'finished', 'all'] as const).every((q) => filterSoeActions([], q, now).length === 0));
done();
