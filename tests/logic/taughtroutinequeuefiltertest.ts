// Taught routines in use queue filter (#2114): queues mean the stopped and mode facts each routine badge already states.
import { ok, done } from './_ok';
import { filterTaughtRoutines, type TaughtRoutineQueue, type TaughtRoutineRow } from '../../src/kernel/agents/book';

const rows = [
  { id: 'a', stopped: false, mode: 'shadow' },
  { id: 'b', stopped: false, mode: 'alone' },
  { id: 'c', stopped: true, mode: 'propose' },
  { id: 'd', stopped: false, mode: 'propose' },
  { id: 'e', stopped: false, mode: 'off' },
  { id: 'f', stopped: true, mode: 'alone' },
] as (TaughtRoutineRow & { id: string })[];
const ids = (q: TaughtRoutineQueue) => filterTaughtRoutines(rows, q).map((r) => r.id).join(',');

ok('all keeps every routine in use in list order', ids('all') === 'a,b,c,d,e,f');
ok('needs attention is stopped or set to act alone', ids('attention') === 'b,c,f');
ok('stopped is the routines whose badge reads Stopped', ids('stopped') === 'c,f');
ok('acts alone excludes a stopped routine, whose badge reads Stopped', ids('alone') === 'b');
ok('proposes excludes a stopped routine', ids('propose') === 'd');
ok('shadow or off holds both quiet modes', ids('shadow') === 'a,e');
ok(
  'stopped, acts alone, proposes and shadow-or-off partition the list',
  filterTaughtRoutines(rows, 'stopped').length + filterTaughtRoutines(rows, 'alone').length + filterTaughtRoutines(rows, 'propose').length + filterTaughtRoutines(rows, 'shadow').length === rows.length,
);
ok('a routine is in exactly one of those queues', (['stopped', 'alone', 'propose', 'shadow'] as TaughtRoutineQueue[]).filter((q) => filterTaughtRoutines(rows, q).includes(rows[5])).length === 1);
ok('no routines, no queue entries', filterTaughtRoutines([], 'attention').length === 0);
done();
