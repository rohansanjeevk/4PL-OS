// Supply planning gaps queue filter (#2119): queues mean the size and chosen-option facts each gap row states.
import { ok, done } from './_ok';
import { filterSupplyGaps, type SupplyGapQueue } from '../../src/kernel/supplyplan';

const rows = [
  { id: 'a', size: 100 },
  { id: 'b', size: 100, chosen: { covers: 40 } },
  { id: 'c', size: 100, chosen: { covers: 100 } },
  { id: 'd', size: 0 },
  { id: 'e', size: 0, chosen: { covers: 10 } },
  { id: 'f', size: 50, chosen: { covers: 80 } },
];
const ids = (q: SupplyGapQueue) => filterSupplyGaps(rows, q).map((r) => r.id).join(',');

ok('all keeps every gap in list order', ids('all') === 'a,b,c,d,e,f');
ok('needs attention is a real gap still open after any chosen option', ids('attention') === 'a,b');
ok('no option chosen is only real gaps without one', ids('unchosen') === 'a');
ok('option chosen is only real gaps with one, covered or not', ids('chosen') === 'b,c,f');
ok('only at the high end is a gap of no size at the middle of the range', ids('high') === 'd,e');
ok(
  'no option chosen, option chosen and only at the high end partition the list',
  filterSupplyGaps(rows, 'unchosen').length + filterSupplyGaps(rows, 'chosen').length + filterSupplyGaps(rows, 'high').length === rows.length,
);
ok('a gap is in exactly one of those queues', (['unchosen', 'chosen', 'high'] as SupplyGapQueue[]).filter((q) => filterSupplyGaps(rows, q).includes(rows[1])).length === 1);
ok('a chosen option covering the whole gap needs no attention', !filterSupplyGaps(rows, 'attention').includes(rows[2]));
ok('no gaps, no queue entries', filterSupplyGaps([], 'attention').length === 0);
done();
