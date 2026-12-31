// Peers queue filter (#1954): the bottom quarter is a percentile under 25, the middle
// half 25 to under 75, the top quarter 75 and over, and all keeps the order.
import { filterRankings, type RankingQueue } from '../../src/kernel/peers';
import { ok, done } from './_ok';

const rankings = [
  { key: 'a', pct: 0 },
  { key: 'b', pct: 24.9 },
  { key: 'c', pct: 25 },
  { key: 'd', pct: 50 },
  { key: 'e', pct: 74.9 },
  { key: 'f', pct: 75 },
  { key: 'g', pct: 100 },
];
const keys = (q: RankingQueue) => filterRankings(rankings, q).map((r) => r.key).join();

ok('all shows every ranking in order', keys('all') === 'a,b,c,d,e,f,g');
ok('bottom quarter is under 25', keys('bottom') === 'a,b');
ok('middle half includes 25 and excludes 75', keys('middle') === 'c,d,e');
ok('top quarter includes 75 and 100', keys('top') === 'f,g');
ok('queues together cover all without overlap', keys('bottom').split(',').length + keys('middle').split(',').length + keys('top').split(',').length === rankings.length);
ok('no rankings filters to nothing', filterRankings([], 'bottom').length === 0);
done();
