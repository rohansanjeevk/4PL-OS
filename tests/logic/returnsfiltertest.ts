// Returns queue filter (#1892): open still has a next step (the header count's meaning),
// overdue is open with a step overdue (the header sub-line's), finished has no next step,
// and all keeps the order. A finished return with an overdue step stays finished only.
import { filterReturns, type ReturnQueue, type Step } from '../../src/kernel/returns';
import { ok, done } from './_ok';

const ret = (key: string, next: Step | null, overdue = false) => ({ key, next, steps: [{ overdue }] });
const list = [ret('open-1', 'authorise'), ret('late-1', 'receive', true), ret('done-1', null), ret('open-2', 'dispose'), ret('refused-1', null, true)];
const keys = (q: ReturnQueue) => filterReturns(list, q).map((x) => x.key).join();

ok('all shows every return in order', keys('all') === 'open-1,late-1,done-1,open-2,refused-1');
ok('open is a next step still to do', keys('open') === 'open-1,late-1,open-2');
ok('overdue is open with a step overdue', keys('overdue') === 'late-1');
ok('finished has no next step, overdue step or not', keys('finished') === 'done-1,refused-1');
ok('open and finished partition the returns', filterReturns(list, 'open').length + filterReturns(list, 'finished').length === list.length);
ok('overdue sits inside open', filterReturns(list, 'overdue').every((r) => filterReturns(list, 'open').includes(r)));
ok('no returns filters to nothing', filterReturns([], 'overdue').length === 0);
done();
