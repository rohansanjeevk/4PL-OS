// The past-actions queue filter (#1984): saved most, saved half or fewer and not yet delivered partition
// the list by the same delivered and saved rate each row states; exactly half saved is half-or-fewer, and
// an action with nothing delivered yet is in neither saved queue.
import { ok, done } from './_ok';
import { filterSuggestions, type SuggestionQueue } from '../../src/kernel/precedent';

const rows = [
  { action: 'mostly saved', delivered: 4, saved: 3, rate: 0.75 },
  { action: 'all saved', delivered: 2, saved: 2, rate: 1 },
  { action: 'exactly half', delivered: 4, saved: 2, rate: 0.5 },
  { action: 'none saved', delivered: 3, saved: 0, rate: 0 },
  { action: 'not delivered', delivered: 0, saved: 0, rate: null },
];
const names = (q: SuggestionQueue) => filterSuggestions(rows, q).map((g) => g.action).join(',');

ok('all actions shows every row', names('all') === 'mostly saved,all saved,exactly half,none saved,not delivered');
ok('saved most is over half delivered on time', names('savedMost') === 'mostly saved,all saved');
ok('saved half or fewer includes exactly half', names('savedHalfOrFewer') === 'exactly half,none saved');
ok('not yet delivered is nothing delivered', names('notDelivered') === 'not delivered');
ok(
  'the three queues partition the list',
  filterSuggestions(rows, 'savedMost').length + filterSuggestions(rows, 'savedHalfOrFewer').length + filterSuggestions(rows, 'notDelivered').length === rows.length,
);
ok('an action with nothing delivered is in neither saved queue', !names('savedMost').includes('not delivered') && !names('savedHalfOrFewer').includes('not delivered'));
ok('an empty list stays empty in every queue', (['savedMost', 'savedHalfOrFewer', 'notDelivered', 'all'] as const).every((q) => filterSuggestions([], q).length === 0));
done();
