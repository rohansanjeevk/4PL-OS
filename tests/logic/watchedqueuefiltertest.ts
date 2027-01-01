// Planning desk watched queue filter (#2116): queues mean the state each watched row already states.
import { ok, done } from './_ok';
import { filterWatched, type WatchedQueue, type WatchState } from '../../src/kernel/planningdesk';

const rows = [
  { id: 'a', state: 'in range' },
  { id: 'b', state: 'decision' },
  { id: 'c', state: 'not judged' },
  { id: 'd', state: 'left its range, no decision needed' },
  { id: 'e', state: 'decision' },
] as { id: string; state: WatchState }[];
const ids = (q: WatchedQueue) => filterWatched(rows, q).map((r) => r.id).join(',');

ok('all keeps every watched item in list order', ids('all') === 'a,b,c,d,e');
ok('needs attention is a decision raised or out of range but covered', ids('attention') === 'b,d,e');
ok('decision raised is only those rows', ids('decision') === 'b,e');
ok('out of range, covered is only those rows', ids('covered') === 'd');
ok('not judged is only those rows', ids('notjudged') === 'c');
ok('in range is only those rows', ids('inrange') === 'a');
ok(
  'decision, covered, not judged and in range partition the list',
  filterWatched(rows, 'decision').length + filterWatched(rows, 'covered').length + filterWatched(rows, 'notjudged').length + filterWatched(rows, 'inrange').length === rows.length,
);
ok('a watched item is in exactly one of those queues', (['decision', 'covered', 'notjudged', 'inrange'] as WatchedQueue[]).filter((q) => filterWatched(rows, q).includes(rows[3])).length === 1);
ok('needs attention and the quiet queues partition the list', filterWatched(rows, 'attention').length + filterWatched(rows, 'notjudged').length + filterWatched(rows, 'inrange').length === rows.length);
ok('no watched items, no queue entries', filterWatched([], 'attention').length === 0);
done();
