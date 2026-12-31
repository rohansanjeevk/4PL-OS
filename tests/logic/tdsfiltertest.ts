// TDS carrier queue filter (#1938): needs attention is a carrier with no tax details
// recorded or no PAN held; a declaration for the year and the standard rates are in
// neither, and all keeps the order.
import { filterTdsCarriers, type TdsBasis, type TdsQueue } from '../../src/kernel/tds';
import { ok, done } from './_ok';

const row = (key: string, basis: TdsBasis) => ({ key, basis });
const list = [row('a', 'not recorded'), row('b', 'no PAN'), row('c', 'declaration'), row('d', 'individual'), row('e', 'other'), row('f', 'none in market')];
const keys = (q: TdsQueue) => filterTdsCarriers(list, q).map((x) => x.key).join();

ok('all shows every carrier in order', keys('all') === 'a,b,c,d,e,f');
ok('needs attention is not recorded or no PAN held', keys('attention') === 'a,b');
ok('not recorded is only carriers with nothing recorded', keys('not recorded') === 'a');
ok('no PAN held is only carriers without a PAN', keys('no PAN') === 'b');
ok('declaration held is only exempt carriers', keys('declaration') === 'c');
ok('standard rate is individual or other with a PAN', keys('standard') === 'd,e');
ok('needs attention and the rest partition the list', filterTdsCarriers(list, 'attention').length + list.filter((x) => !filterTdsCarriers(list, 'attention').includes(x)).length === list.length);
ok('no carriers filters to nothing', filterTdsCarriers([], 'attention').length === 0);
done();
