// SLA budget queue filter (#1934): needs attention is a client whose target is out
// of reach or at risk; on track and nothing-due clients are in neither, and all
// keeps the order.
import { filterBudgets, type BudgetQueue } from '../../src/kernel/slabudget';
import { ok, done } from './_ok';

const row = (key: string, verdict: 'missed' | 'at risk' | 'on track' | 'no deliveries') => ({ key, verdict });
const list = [row('a', 'missed'), row('b', 'at risk'), row('c', 'on track'), row('d', 'no deliveries'), row('e', 'missed')];
const keys = (q: BudgetQueue) => filterBudgets(list, q).map((x) => x.key).join();

ok('all shows every client in order', keys('all') === 'a,b,c,d,e');
ok('needs attention is out of reach or at risk', keys('attention') === 'a,b,e');
ok('out of reach is only missed targets', keys('missed') === 'a,e');
ok('at risk is only at-risk clients', keys('at risk') === 'b');
ok('on track is only on-track clients', keys('on track') === 'c');
ok('needs attention and the rest partition the list', filterBudgets(list, 'attention').length + list.filter((x) => !filterBudgets(list, 'attention').includes(x)).length === list.length);
ok('no clients filters to nothing', filterBudgets([], 'attention').length === 0);
done();
