// The should-cost toll list queue filter (#2024): stale is checked before the latest 1 April fee
// revision, fresh is checked since it, and the two partition the tolls; plazas not recorded is its own queue.
import { ok, done } from './_ok';
import { aprilBefore, filterTolls, type TollQueue } from '../../src/kernel/shouldcost';

const now = Date.UTC(2026, 6, 15); // after the 1 April 2026 revision
const revision = aprilBefore(now);
const tolls = [
  { id: 'old', checkedAt: revision - 864e5, plazas: 18 },
  { id: 'edge', checkedAt: revision, plazas: undefined },
  { id: 'new', checkedAt: revision + 864e5, plazas: 4 },
];
const ids = (q: TollQueue) => filterTolls(tolls, q, now).map((t) => t.id).join(',');

ok('all shows every toll', ids('all') === 'old,edge,new');
ok('stale is checked before the revision', ids('stale') === 'old');
ok('checked on the revision day itself is fresh, not stale', ids('fresh') === 'edge,new');
ok('stale and fresh partition the tolls', filterTolls(tolls, 'stale', now).length + filterTolls(tolls, 'fresh', now).length === tolls.length);
ok('plazas not recorded is only the toll with no plaza count', ids('noPlazas') === 'edge');
ok('before the revision the same tolls read the other way', filterTolls(tolls, 'stale', Date.UTC(2026, 1, 1)).map((t) => t.id).join(',') === '');
ok('an empty list stays empty in every queue', (['stale', 'fresh', 'noPlazas', 'all'] as const).every((q) => filterTolls([], q, now).length === 0));
done();
