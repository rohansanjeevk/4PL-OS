// Bills at arrival queue filter (#1900): waiting is not surrendered or no bill recorded
// (the stat line's meaning), clear is surrendered or sea waybill, and all keeps the order.
import { filterArrivalBills, type ArrivalQueue, type ArrivalState } from '../../src/kernel/etrade';
import { ok, done } from './_ok';

const row = (key: string, state: ArrivalState) => ({ key, state });
const list = [row('a', 'held'), row('b', 'none'), row('c', 'surrendered'), row('d', 'waybill'), row('e', 'held')];
const keys = (q: ArrivalQueue) => filterArrivalBills(list, q).map((x) => x.key).join();

ok('all shows every arrival in order', keys('all') === 'a,b,c,d,e');
ok('waiting is held and none, as the stat line counts', keys('waiting') === 'a,b,e');
ok('not surrendered is only held', keys('held') === 'a,e');
ok('no bill recorded is only none', keys('none') === 'b');
ok('clear is surrendered and waybill, as the stat line counts', keys('clear') === 'c,d');
ok('waiting and clear partition the arrivals', filterArrivalBills(list, 'waiting').length + filterArrivalBills(list, 'clear').length === list.length);
ok('held and none partition waiting', filterArrivalBills(list, 'held').length + filterArrivalBills(list, 'none').length === filterArrivalBills(list, 'waiting').length);
ok('no arrivals filters to nothing', filterArrivalBills([], 'waiting').length === 0);
done();
