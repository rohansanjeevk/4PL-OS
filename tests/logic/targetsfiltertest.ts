// Targets queue filter (#1904): needs attention is unlikely or uncertain (the summary's
// meanings), each standing is its own queue, and all keeps the order.
import { filterTargets, type Standing, type TargetQueue } from '../../src/kernel/mtargets';
import { ok, done } from './_ok';

const row = (key: string, standing: Standing) => ({ key, standing });
const list = [row('a', 'unlikely'), row('b', 'uncertain'), row('c', 'likely'), row('d', 'unknown'), row('e', 'unlikely')];
const keys = (q: TargetQueue) => filterTargets(list, q).map((x) => x.key).join();

ok('all shows every target in order', keys('all') === 'a,b,c,d,e');
ok('needs attention is unlikely and uncertain, as the summary counts', keys('attention') === 'a,b,e');
ok('unlikely is only unlikely', keys('unlikely') === 'a,e');
ok('uncertain is only uncertain', keys('uncertain') === 'b');
ok('likely is only likely', keys('likely') === 'c');
ok('not enough weeks is only unknown', keys('unknown') === 'd');
ok('the four standings partition the targets', (['unlikely', 'uncertain', 'likely', 'unknown'] as const).reduce((n, q) => n + filterTargets(list, q).length, 0) === list.length);
ok('unlikely and uncertain partition needs attention', filterTargets(list, 'unlikely').length + filterTargets(list, 'uncertain').length === filterTargets(list, 'attention').length);
ok('no targets filters to nothing', filterTargets([], 'attention').length === 0);
done();
