// Approved shared loads queue filter (#1872): needs action is approved, offered or covered;
// waiting to offer, waiting on carriers, ready to book and booked partition the rest of the
// shown list with it, and all keeps the order.
import { filterSharedPools, type PoolState } from '../../src/kernel/sharedloads';
import { ok, done } from './_ok';

const pool = (id: string, status: PoolState['status']) => ({ id, status });
const pools = [
  pool('approved-1', 'approved'),
  pool('offered-1', 'offered'),
  pool('covered-1', 'covered'),
  pool('booked-1', 'booked'),
  pool('offered-2', 'offered'),
];
const ids = (q: Parameters<typeof filterSharedPools>[1]) => filterSharedPools(pools, q).map((x) => x.id).join();

ok('all shows every approved pool in order', ids('all') === 'approved-1,offered-1,covered-1,booked-1,offered-2');
ok('needs action is approved, offered and covered, never booked', ids('attention') === 'approved-1,offered-1,covered-1,offered-2');
ok('each stage is its own queue', ids('to-offer') === 'approved-1' && ids('waiting') === 'offered-1,offered-2' && ids('ready') === 'covered-1' && ids('booked') === 'booked-1');
ok(
  'the stage queues partition the approved pools',
  filterSharedPools(pools, 'to-offer').length + filterSharedPools(pools, 'waiting').length + filterSharedPools(pools, 'ready').length + filterSharedPools(pools, 'booked').length === pools.length,
);
ok('no pools filters to nothing', filterSharedPools([], 'attention').length === 0);
done();
