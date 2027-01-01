// Stock at risk site queue filter (#1946): short is a site with a short line, at risk
// only is a site with at-risk lines and none short, and all keeps the order.
import { filterSites, type SiteQueue } from '../../src/kernel/stock';
import { ok, done } from './_ok';

const sites = [
  { key: 'a', short: 2, atRisk: 1 },
  { key: 'b', short: 0, atRisk: 3 },
  { key: 'c', short: 1, atRisk: 0 },
  { key: 'd', short: 0, atRisk: 0 },
];
const keys = (q: SiteQueue) => filterSites(sites, q).map((s) => s.key).join();

ok('all shows every site in order', keys('all') === 'a,b,c,d');
ok('short is a site with a short line, even if also at risk', keys('short') === 'a,c');
ok('at risk only has at-risk lines and none short', keys('at-risk-only') === 'b');
ok('a site with neither is in no queue but all', !keys('short').includes('d') && !keys('at-risk-only').includes('d'));
ok('no sites filters to nothing', filterSites([], 'short').length === 0);
done();
