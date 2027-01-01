// Labour plan queue filter (#1896): short is every shift short at the middle volume (the
// summary line's meaning, sure ones included), sure short is short even at the low end,
// covered is the rest, and all keeps the order.
import { filterShifts, type LabourQueue, type ShiftNeed } from '../../src/kernel/labour';
import { ok, done } from './_ok';

const row = (key: string, state: ShiftNeed['state']) => ({ key, state });
const list = [row('mon-am', 'covered'), row('mon-pm', 'short'), row('tue-am', 'sure short'), row('tue-pm', 'covered'), row('wed-am', 'short')];
const keys = (q: LabourQueue) => filterShifts(list, q).map((x) => x.key).join();

ok('all shows every shift in order', keys('all') === 'mon-am,mon-pm,tue-am,tue-pm,wed-am');
ok('short includes the sure ones, as the summary counts', keys('short') === 'mon-pm,tue-am,wed-am');
ok('sure short is only those short even at the low end', keys('sure short') === 'tue-am');
ok('covered is the rest', keys('covered') === 'mon-am,tue-pm');
ok('short and covered partition the shifts', filterShifts(list, 'short').length + filterShifts(list, 'covered').length === list.length);
ok('sure short sits inside short', filterShifts(list, 'sure short').every((x) => filterShifts(list, 'short').includes(x)));
ok('no shifts filters to nothing', filterShifts([], 'short').length === 0);
done();
