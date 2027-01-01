// Value delivered queue filter (#2108): queues mean the basis and amount each line already states.
import { ok, done } from './_ok';
import { filterValueLines, type ValueLine, type ValueQueue } from '../../src/kernel/value';

const rows = [
  { basis: 'measured', amount: 6200 },
  { basis: 'estimated', amount: 23000 },
  { basis: 'measured', amount: 0 },
  { basis: 'estimated', amount: -500 },
  { basis: 'measured', amount: 3 },
] as unknown as ValueLine[];
const idx = (q: ValueQueue) => filterValueLines(rows, q).map((r) => rows.indexOf(r)).join(',');
ok('all keeps every line in order', idx('all') === '0,1,2,3,4');
ok('measured and estimated partition the lines', idx('measured') === '0,2,4' && idx('estimated') === '1,3');
ok('needs attention is an estimate, or nothing delivered', idx('attention') === '1,2,3');
ok('exactly nothing delivered needs a look', filterValueLines(rows, 'attention').includes(rows[2]));
ok('measured with something delivered', idx('delivered') === '0,4');
ok('needs attention and delivered partition the lines', filterValueLines(rows, 'attention').length + filterValueLines(rows, 'delivered').length === rows.length);
ok('an estimate is never in delivered, however large', !filterValueLines(rows, 'delivered').includes(rows[1]));
ok('no lines, no queue entries', filterValueLines([], 'attention').length === 0);
done();
