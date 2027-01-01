// The Team workload by-person queue filter (#2006): needs attention is past the clock, clear is
// nothing open, and has-open-work and clear partition the people by the counts each row states.
import { ok, done } from './_ok';
import { filterPeople, type WorkloadQueue } from '../../src/kernel/workload';

const people = [
  { id: 'late', open: 3, pastClock: 1 },
  { id: 'busy', open: 2, pastClock: 0 },
  { id: 'clear', open: 0, pastClock: 0 },
];
const ids = (q: WorkloadQueue) => filterPeople(people, q).map((p) => p.id).join(',');

ok('all shows every person', ids('all') === 'late,busy,clear');
ok('needs attention is the people past the clock', ids('attention') === 'late');
ok('has open work is the people with anything open', ids('open') === 'late,busy');
ok('clear is the people with nothing open', ids('clear') === 'clear');
ok('has open work and clear partition the people', filterPeople(people, 'open').length + filterPeople(people, 'clear').length === people.length);
ok('nobody past the clock is in the clear queue', !filterPeople(people, 'clear').some((p) => p.pastClock > 0));
ok('a team with nothing past the clock has an empty needs-attention queue', filterPeople([{ open: 1, pastClock: 0 }], 'attention').length === 0);
ok('an empty list stays empty in every queue', (['attention', 'open', 'clear', 'all'] as const).every((q) => filterPeople([], q).length === 0));
done();
