// Carrier review agreed-actions queue filter (#1918): open is not ticked, overdue is
// open past its due date, carried forward is open and carried, done is ticked, and
// all keeps the order. The pack itself is not filtered.
import { filterActions, type ActionQueue } from '../../src/kernel/carrierreview';
import { ok, done } from './_ok';

const now = 1_000_000;
const row = (key: string, ticked: boolean, carried: boolean, dueAt: number | null) => ({ key, ticked, carried, dueAt });
const list = [
  row('a', false, true, now - 1),
  row('b', false, false, now + 1),
  row('c', true, true, now - 1),
  row('d', false, true, null),
  row('e', true, false, null),
];
const keys = (q: ActionQueue) => filterActions(list, q, now).map((x) => x.key).join();

ok('all shows every action in order', keys('all') === 'a,b,c,d,e');
ok('open is not ticked', keys('open') === 'a,b,d');
ok('overdue is open past its due date', keys('overdue') === 'a');
ok('carried forward is open and carried', keys('carried') === 'a,d');
ok('done is ticked', keys('done') === 'c,e');
ok('open and done partition the actions', filterActions(list, 'open', now).length + filterActions(list, 'done', now).length === list.length);
ok('an unusable now shows no overdue actions rather than guessing', filterActions(list, 'overdue', Number.NaN).length === 0);
ok('no actions filters to nothing', filterActions([], 'open', now).length === 0);
done();
