// Freight budget queue filter (#1936): needs attention is a month over budget
// on invoiced shipments; a budgeted month with nothing invoiced yet is waiting,
// neither over nor under, and all keeps the order.
import { filterBudgetMonths, type BudgetMonthQueue } from '../../src/kernel/budget';
import { ok, done } from './_ok';

const row = (key: string, budgetInr: number | null, varianceTotal: number | null) => ({ key, budgetInr, varianceTotal });
const list = [row('a', 100, 20), row('b', 100, -5), row('c', 100, 0), row('d', 100, null), row('e', null, null), row('f', 100, 1)];
const keys = (q: BudgetMonthQueue) => filterBudgetMonths(list, q).map((x) => x.key).join();

ok('all shows every month in order', keys('all') === 'a,b,c,d,e,f');
ok('needs attention is over budget', keys('attention') === 'a,f');
ok('over budget is only positive variance', keys('over') === 'a,f');
ok('under or on budget includes exactly on budget', keys('under') === 'b,c');
ok('nothing invoiced yet is budgeted with no variance', keys('waiting') === 'd');
ok('no budget is only months without one', keys('no budget') === 'e');
ok('queues partition the list', ['over', 'under', 'waiting', 'no budget'].reduce((n, q) => n + filterBudgetMonths(list, q as BudgetMonthQueue).length, 0) === list.length);
ok('no months filters to nothing', filterBudgetMonths([], 'attention').length === 0);
done();
