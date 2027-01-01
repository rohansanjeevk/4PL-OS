// Sourcing calendar queue filter (#1912): needs action now is tender overdue or no
// contract in force (the statuses each row already states), each other queue is one
// status, and all keeps the order.
import { filterCalendarRows, type CalendarQueue, type CalendarRow } from '../../src/kernel/category';
import { ok, done } from './_ok';

const row = (key: string, status: CalendarRow['status']) => ({ key, status });
const list = [row('a', 'overdue'), row('b', 'due-soon'), row('c', 'open-tender'), row('d', 'planned'), row('e', 'no-contract'), row('f', 'overdue')];
const keys = (q: CalendarQueue) => filterCalendarRows(list, q).map((x) => x.key).join();

ok('all shows every lane in order', keys('all') === 'a,b,c,d,e,f');
ok('needs action now is overdue and no contract', keys('action') === 'a,e,f');
ok('tender soon is only due-soon', keys('due-soon') === 'b');
ok('tender open is only open-tender', keys('open-tender') === 'c');
ok('planned is only planned', keys('planned') === 'd');
ok('the queues partition the lanes', (['action', 'due-soon', 'open-tender', 'planned'] as const).reduce((n, q) => n + filterCalendarRows(list, q).length, 0) === list.length);
ok('no lanes filters to nothing', filterCalendarRows([], 'action').length === 0);
done();
