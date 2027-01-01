// Inventory policy queue filter (#1916): needs attention is a shortfall or an excess
// (the flags each target row already states), each other queue is one flag, and all
// keeps the order.
import { filterTargets, type Target, type TargetQueue } from '../../src/kernel/stockpolicy';
import { ok, done } from './_ok';

const row = (key: string, flag: Target['flag']) => ({ key, flag });
const list = [row('a', 'shortfall'), row('b', 'in range'), row('c', 'excess'), row('d', 'shortfall'), row('e', 'in range')];
const keys = (q: TargetQueue) => filterTargets(list, q).map((x) => x.key).join();

ok('all shows every target in order', keys('all') === 'a,b,c,d,e');
ok('needs attention is shortfall and excess', keys('attention') === 'a,c,d');
ok('shortfall is only shortfall', keys('shortfall') === 'a,d');
ok('excess is only excess', keys('excess') === 'c');
ok('in range is only in range', keys('in range') === 'b,e');
ok('the queues partition the targets', (['attention', 'in range'] as const).reduce((n, q) => n + filterTargets(list, q).length, 0) === list.length);
ok('no targets filters to nothing', filterTargets([], 'attention').length === 0);
done();
