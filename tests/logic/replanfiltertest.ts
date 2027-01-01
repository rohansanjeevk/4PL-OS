// Re-planning decided queue filter (#1924): one decided status each, in the same
// status meanings each row already states, and all keeps the order.
import { filterDecided, type DecidedQueue, type ProposalState } from '../../src/kernel/replan';
import { ok, done } from './_ok';

const row = (key: string, status: ProposalState['status']) => ({ key, status });
const list = [row('a', 'approved'), row('b', 'turned down'), row('c', 'approved')];
const keys = (q: DecidedQueue) => filterDecided(list, q).map((x) => x.key).join();

ok('all shows every decided proposal in order', keys('all') === 'a,b,c');
ok('approved is only approved', keys('approved') === 'a,c');
ok('turned down is only turned down', keys('turned down') === 'b');
ok('the queues partition the decided proposals', filterDecided(list, 'approved').length + filterDecided(list, 'turned down').length === list.length);
ok('no decided proposals filters to nothing', filterDecided([], 'approved').length === 0);
done();
