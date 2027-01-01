// Forecast and space lane queue filter (#1914): held/minimum mean what the lane option states.
import { ok, done } from './_ok';
import { filterAllocationLanes } from '../../src/kernel/allocation';

const lanes = [{ key: 'ocean|A|B' }, { key: 'air|C|D' }, { key: 'road|E|F' }, { key: 'ocean|G|H' }];
const allocations = [
  { laneKey: 'ocean|A|B', minPerWeek: 5 },
  { laneKey: 'air|C|D', minPerWeek: 0 },
  { laneKey: 'ocean|G|H' },
];
const keys = (q: Parameters<typeof filterAllocationLanes>[2]) => filterAllocationLanes(lanes, allocations, q).map((l) => l.key).join(',');
ok('all keeps every lane in order', keys('all') === 'ocean|A|B,air|C|D,road|E|F,ocean|G|H');
ok('space held is any allocation on the lane', keys('held') === 'ocean|A|B,air|C|D,ocean|G|H');
ok('with a minimum needs a positive minimum', keys('minimum') === 'ocean|A|B');
ok('no space held is the complement of held', keys('none') === 'road|E|F');
ok('held and none partition all lanes', filterAllocationLanes(lanes, allocations, 'held').length + filterAllocationLanes(lanes, allocations, 'none').length === lanes.length);
ok('no lanes, no queue entries', filterAllocationLanes([], allocations, 'held').length === 0);
ok('no allocations, every lane has no space held', filterAllocationLanes(lanes, [], 'none').length === lanes.length);
done();
