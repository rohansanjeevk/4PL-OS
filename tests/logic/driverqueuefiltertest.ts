// Why did it move driver queue filter (#2096): queues mean what the driver row already states.
import { ok, done } from './_ok';
import { filterDrivers, type DriverQueue } from '../../src/kernel/explain';

const drivers = [
  { total: 0.04, valueBefore: 0.8, valueNow: 0.84 },
  { total: -0.03, valueBefore: 0.9, valueNow: 0.87 },
  { total: 0, valueBefore: 0.7, valueNow: 0.7 },
  { total: 5e-13, valueBefore: 0.6, valueNow: 0.6 }, // under the row’s no-effect threshold
  { total: 0.02, valueBefore: null, valueNow: 0.75 }, // new since before, raised it
  { total: -0.01, valueBefore: 0.65, valueNow: null }, // gone since before, lowered it
  { total: 1e-12, valueBefore: 0.5, valueNow: 0.5 }, // exactly at the threshold: raised, as the row shows an effect
];
const idx = (q: DriverQueue) => filterDrivers(drivers, q).map((d) => drivers.indexOf(d)).join(',');
ok('all keeps every group in order', idx('all') === '0,1,2,3,4,5,6');
ok('raised it', idx('raised') === '0,4,6');
ok('lowered it', idx('lowered') === '1,5');
ok('no effect is under the row threshold', idx('none') === '2,3');
ok('raised, lowered and no effect partition the groups', filterDrivers(drivers, 'raised').length + filterDrivers(drivers, 'lowered').length + filterDrivers(drivers, 'none').length === drivers.length);
ok('new since before', idx('new') === '4');
ok('gone since before', idx('gone') === '5');
ok('no groups, no queue entries', filterDrivers([], 'raised').length === 0);
done();
