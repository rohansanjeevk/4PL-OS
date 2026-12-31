// Slotting moves queue filter (#1942): not slotted yet has no place to move from, heavy
// is the floor-only meaning each row states, paired is a partner at PAIR_SHARE or more,
// and all keeps the order.
import { filterMoves, PAIR_SHARE, type Move, type MoveQueue } from '../../src/kernel/slotting';
import { ok, done } from './_ok';

const moves: Move[] = [
  { sku: 'A', from: 'A01-B01-F', to: 'A01-B02-F' },
  { sku: 'B', to: 'A01-B01-F' },
  { sku: 'C', from: 'A01-B03-U', to: 'A01-B01-U' },
  { sku: 'D', to: 'A01-B04-F' },
  { sku: 'GONE', to: 'A01-B05-F' },
];
const items = [
  { sku: 'A', heavy: false },
  { sku: 'B', heavy: true },
  { sku: 'C', heavy: false },
  { sku: 'D', heavy: true },
];
const pairs = new Map([
  ['A', { share: PAIR_SHARE }],
  ['C', { share: PAIR_SHARE - 0.01 }],
  ['D', { share: 0.9 }],
]);
const skus = (q: MoveQueue) => filterMoves(moves, items, pairs, q).map((m) => m.sku).join();

ok('all shows every move in order', skus('all') === 'A,B,C,D,GONE');
ok('not slotted yet is a move with no place to move from', skus('unslotted') === 'B,D,GONE');
ok('heavy is only items the row calls floor only', skus('heavy') === 'B,D');
ok('paired is a partner at the named share or more', skus('paired') === 'A,D');
ok('an item no longer at the site is in no queue but all and unslotted', !skus('heavy').includes('GONE') && !skus('paired').includes('GONE'));
ok('no moves filters to nothing', filterMoves([], items, pairs, 'heavy').length === 0);
done();
