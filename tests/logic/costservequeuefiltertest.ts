// The cost-to-serve by-group queue filter (#2026): below target and at or above target partition the
// groups, shipments at a loss is its own queue, and needs attention is either of those.
import { ok, done } from './_ok';
import { filterServeGroups, type ServeQueue } from '../../src/kernel/costserve';

const groups = [
  { key: 'loss-below', losing: 2, repriceBy: 0.12 },
  { key: 'loss-at', losing: 1, repriceBy: null },
  { key: 'clean-below', losing: 0, repriceBy: 0.03 },
  { key: 'clean-at', losing: 0, repriceBy: null },
];
const keys = (q: ServeQueue) => filterServeGroups(groups, q).map((g) => g.key).join(',');

ok('all shows every group', keys('all') === 'loss-below,loss-at,clean-below,clean-at');
ok('shipments at a loss is only groups with a losing shipment', keys('losing') === 'loss-below,loss-at');
ok('below target is only groups that must reprice', keys('below') === 'loss-below,clean-below');
ok('at or above target is only groups already there', keys('atTarget') === 'loss-at,clean-at');
ok('below and at-or-above partition the groups', filterServeGroups(groups, 'below').length + filterServeGroups(groups, 'atTarget').length === groups.length);
ok('needs attention is at a loss or below target, counted once', keys('attention') === 'loss-below,loss-at,clean-below');
ok('an empty list stays empty in every queue', (['attention', 'losing', 'below', 'atTarget', 'all'] as const).every((q) => filterServeGroups([], q).length === 0));
done();
