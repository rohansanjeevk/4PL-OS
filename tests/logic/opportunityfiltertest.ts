// Opportunities service-risk queue filter (#1932): service not worse is lower, possibly lower or
// similar; possibly worse is possibly higher or higher; unknown stands alone, and all keeps the order.
import { filterOpportunities, type OpportunityQueue } from '../../src/kernel/opportunity';
import { ok, done } from './_ok';

const list = [
  { key: 'a', riskLevel: 'lower' },
  { key: 'b', riskLevel: 'possibly lower' },
  { key: 'c', riskLevel: 'similar' },
  { key: 'd', riskLevel: 'possibly higher' },
  { key: 'e', riskLevel: 'higher' },
  { key: 'f', riskLevel: 'unknown' },
] as const;
const keys = (q: OpportunityQueue) => filterOpportunities(list, q).map((x) => x.key).join();

ok('all shows every opportunity in order', keys('all') === 'a,b,c,d,e,f');
ok('service not worse is lower, possibly lower or similar', keys('not-worse') === 'a,b,c');
ok('service possibly worse is possibly higher or higher', keys('possibly-worse') === 'd,e');
ok('service unknown stands alone', keys('unknown') === 'f');
ok('the three queues partition the list', filterOpportunities(list, 'not-worse').length + filterOpportunities(list, 'possibly-worse').length + filterOpportunities(list, 'unknown').length === list.length);
ok('no opportunities filters to nothing', filterOpportunities([], 'not-worse').length === 0);
done();
