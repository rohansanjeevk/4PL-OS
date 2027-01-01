// Stock position queue filter (#1868): needs attention is recount, out or low; short is out or
// low; covered and no-rate-yet partition the rest with recount, and all keeps the order.
import { filterStockPositions, type Position } from '../../src/kernel/inventory';
import { ok, done } from './_ok';

const position = (key: string, state: Position['state']) => ({ key, state });
const positions = [
  position('recount-1', 'recount'),
  position('out-1', 'out'),
  position('low-1', 'low'),
  position('ok-1', 'ok'),
  position('norate-1', 'no rate'),
  position('low-2', 'low'),
];
const keys = (q: Parameters<typeof filterStockPositions>[1]) => filterStockPositions(positions, q).map((x) => x.key).join();

ok('all shows every position in order', keys('all') === 'recount-1,out-1,low-1,ok-1,norate-1,low-2');
ok('needs attention is recount, out and low', keys('attention') === 'recount-1,out-1,low-1,low-2');
ok('short is out and low, without recount', keys('short') === 'out-1,low-1,low-2');
ok('recount, covered and no rate yet are their own queues', keys('recount') === 'recount-1' && keys('covered') === 'ok-1' && keys('no-rate') === 'norate-1');
ok(
  'recount, short, covered and no rate yet partition the positions',
  filterStockPositions(positions, 'recount').length +
    filterStockPositions(positions, 'short').length +
    filterStockPositions(positions, 'covered').length +
    filterStockPositions(positions, 'no-rate').length ===
    positions.length,
);
ok('no positions filters to nothing', filterStockPositions([], 'attention').length === 0);
done();
