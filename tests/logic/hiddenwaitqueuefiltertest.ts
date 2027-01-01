// Waiting outside your menu queue filter (#2100): queues mean what each line already states.
import { ok, done } from './_ok';
import { filterHiddenWaits, type HiddenWaitQueue } from '../../src/kernel/menuwaits';

const waits = [{ n: 7 }, { n: 1 }, { n: 2 }, { n: 1 }];
const idx = (q: HiddenWaitQueue) => filterHiddenWaits(waits, q).map((w) => waits.indexOf(w)).join(',');
ok('all keeps every queue in order', idx('all') === '0,1,2,3');
ok('several waiting is more than one', idx('several') === '0,2');
ok('one waiting is exactly one', idx('one') === '1,3');
ok('several and one partition the list', filterHiddenWaits(waits, 'several').length + filterHiddenWaits(waits, 'one').length === waits.length);
ok('no queues, no queue entries', filterHiddenWaits([], 'several').length === 0);
done();
