// Decarbonisation levers queue filter (#1958): chosen is the recorded tick, saves money is an
// internal cost a tonne under zero, costs money over zero, not priced has no rate, and all
// keeps the order. A lever priced at exactly zero is in neither money queue.
import { filterLevers, type LeverQueue } from '../../src/kernel/decarbon';
import { ok, done } from './_ok';

const levers = [
  { id: 'a', chosen: true, inrPerTonne: -500 },
  { id: 'b', chosen: false, inrPerTonne: -1 },
  { id: 'c', chosen: true, inrPerTonne: 0 },
  { id: 'd', chosen: false, inrPerTonne: 1200 },
  { id: 'e', chosen: false, inrPerTonne: null },
];
const ids = (q: LeverQueue) => filterLevers(levers, q).map((l) => l.id).join();

ok('all shows every lever in order', ids('all') === 'a,b,c,d,e');
ok('chosen is the recorded tick, whatever the price', ids('chosen') === 'a,c');
ok('saves money is a cost a tonne under zero', ids('saving') === 'a,b');
ok('costs money is a cost a tonne over zero, not zero itself', ids('costing') === 'd');
ok('not priced has no rate', ids('unpriced') === 'e');
ok('no levers filters to nothing', filterLevers([], 'chosen').length === 0);
done();
