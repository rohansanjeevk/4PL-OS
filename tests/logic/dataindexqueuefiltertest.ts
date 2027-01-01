// Simulated lane indices queue filter (#2104): queues mean the figure presence each row already states.
import { ok, done } from './_ok';
import { filterDataIndices, type DataIndexQueue } from '../../src/kernel/dataindices';

const fig = { value: 1, low: 1, high: 1, teams: 5, observations: 20 };
const rows = [
  { rateInr: fig, transitDays: fig, onTimePct: fig },
  { transitDays: fig, onTimePct: fig },
  { rateInr: fig, onTimePct: fig },
  { rateInr: fig, transitDays: fig },
  {},
];
const idx = (q: DataIndexQueue) => filterDataIndices(rows, q).map((r) => rows.indexOf(r)).join(',');
ok('all keeps every lane week in order', idx('all') === '0,1,2,3,4');
ok('needs attention is any figure missing', idx('attention') === '1,2,3,4');
ok('no rate yet', idx('no-rate') === '1,4');
ok('no transit yet', idx('no-transit') === '2,4');
ok('no on-time yet', idx('no-ontime') === '3,4');
ok('every figure present', idx('complete') === '0');
ok('needs attention and complete partition the list', filterDataIndices(rows, 'attention').length + filterDataIndices(rows, 'complete').length === rows.length);
ok('a lane week missing two figures is in both queues', filterDataIndices(rows, 'no-rate').includes(rows[4]) && filterDataIndices(rows, 'no-transit').includes(rows[4]));
ok('no lane weeks, no queue entries', filterDataIndices([], 'attention').length === 0);
done();
