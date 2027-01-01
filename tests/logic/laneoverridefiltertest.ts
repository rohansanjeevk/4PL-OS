// The Lane SLA overrides queue filter (#2010): queues follow which of the three shown values an
// override sets, and sets-every-value is only the overrides setting all three.
import { ok, done } from './_ok';
import { filterLaneOverrides, type LaneOverrideQueue, type ModeThresholds } from '../../src/kernel/sla';

const rows: [string, Partial<ModeThresholds>][] = [
  ['ocean|a|b', { etaDriftH: 12, milestoneGraceH: 6, customsH: 24 }],
  ['air|a|c', { customsH: 12 }],
  ['road|a|d', { etaDriftH: 2 }],
  ['road|a|e', { milestoneGraceH: 1 }],
];
const keys = (q: LaneOverrideQueue) => filterLaneOverrides(rows, q).map(([key]) => key).join(',');

ok('all shows every override', keys('all') === 'ocean|a|b,air|a|c,road|a|d,road|a|e');
ok('sets customs is the overrides with a customs time', keys('customs') === 'ocean|a|b,air|a|c');
ok('sets ETA drift is the overrides with a drift value', keys('drift') === 'ocean|a|b,road|a|d');
ok('sets grace is the overrides with a grace value', keys('grace') === 'ocean|a|b,road|a|e');
ok('sets every value is only the override setting all three', keys('every') === 'ocean|a|b');
ok('an override setting one value is never in the every queue', !filterLaneOverrides(rows, 'every').some(([key]) => key === 'air|a|c'));
ok('no customs override means an empty customs queue', filterLaneOverrides([['road|a|d', { etaDriftH: 2 }]], 'customs').length === 0);
ok('an empty list stays empty in every queue', (['customs', 'drift', 'grace', 'every', 'all'] as const).every((q) => filterLaneOverrides([], q).length === 0));
done();
