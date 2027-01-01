// Emission factors queue filter (#1944): carrier figures name a party, GLEC
// defaults have none, and the mode queues partition the saved list.
import { filterFactors, type FactorQueue } from '../../src/kernel/carbonfactors';
import { ok, done } from './_ok';

const row = (id: string, mode: 'road' | 'ocean' | 'air', partyId?: string) => ({ id, mode, partyId });
const list = [row('a', 'road', 'carrier-1'), row('b', 'road'), row('c', 'ocean', 'line-1'), row('d', 'air'), row('e', 'ocean'), row('f', 'air', 'airline-1')];
const keys = (q: FactorQueue) => filterFactors(list, q).map((x) => x.id).join();

ok('all shows every factor in order', keys('all') === 'a,b,c,d,e,f');
ok('carrier figures are the rows naming a party', keys('carrier') === 'a,c,f');
ok('GLEC defaults are the rows with no party', keys('glec') === 'b,d,e');
ok('road is only road factors', keys('road') === 'a,b');
ok('container ship is only ocean factors', keys('ocean') === 'c,e');
ok('air is only air factors', keys('air') === 'd,f');
ok('carrier and GLEC queues partition the list', filterFactors(list, 'carrier').length + filterFactors(list, 'glec').length === list.length);
ok('the mode queues partition the list', ['road', 'ocean', 'air'].reduce((n, q) => n + filterFactors(list, q as FactorQueue).length, 0) === list.length);
ok('no factors filters to nothing', filterFactors([], 'carrier').length === 0);
done();
