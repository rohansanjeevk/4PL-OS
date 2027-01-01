// Market figures series queue filter (#2030): needs attention is out of date, by the same stale,
// practice and unit facts each series card states; out-of-date and up-to-date partition the list.
import { ok, done } from './_ok';
import { filterMarketSeries } from '../../src/kernel/market';

const s = (key: string, stale: boolean, unit: 'trip' | 'index', via?: 'sample') => ({ key, stale, unit, latest: { via } });
const list = [s('a', false, 'trip'), s('b', true, 'trip', 'sample'), s('c', false, 'index'), s('d', true, 'index')];
const keys = (q: Parameters<typeof filterMarketSeries>[1]) => filterMarketSeries(list, q).map((x) => x.key);

ok('all keeps every series in order', keys('all').join() === 'a,b,c,d');
ok('needs attention and out of date are the stale series', keys('attention').join() === 'b,d' && keys('stale').join() === 'b,d');
ok('up to date is the rest, and the two partition the list', keys('fresh').join() === 'a,c' && keys('stale').length + keys('fresh').length === list.length);
ok('practice is only series whose latest figure is a practice figure', keys('practice').join() === 'b');
ok('trend indexes are only index-unit series, stale or not', keys('index').join() === 'c,d');
ok('an empty list stays empty in every queue', (['attention', 'stale', 'practice', 'index', 'fresh', 'all'] as const).every((q) => filterMarketSeries([], q).length === 0));
done();
