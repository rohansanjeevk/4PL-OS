// Spend categories queue filter (#2086): needs attention is leakage or supply risk 0.5 or more,
// the four quadrants partition the categories, by the same quadrant, leakage and risk facts
// each category row states.
import { ok, done } from './_ok';
import { filterCategoryRows, type CategoryRow } from '../../src/kernel/category';

const r = (id: string, quadrant: CategoryRow['quadrant'], leakInr: number, risk: number) => ({ id, quadrant, leakInr, risk });
const rows = [
  r('a', 'strategic', 0, 0.8),
  r('b', 'bottleneck', 5_000, 0.6),
  r('c', 'leverage', 0, 0.2),
  r('d', 'routine', 0, 0.1),
  r('e', 'leverage', 1_000, 0.3),
  r('f', 'routine', 0, 0.5),
];
const ids = (q: Parameters<typeof filterCategoryRows>[1]) => filterCategoryRows(rows, q).map((x) => x.id).join();

ok('all keeps every category in order', ids('all') === 'a,b,c,d,e,f');
ok('needs attention is leakage or risk 0.5 or more', ids('attention') === 'a,b,e,f');
ok('exactly 0.5 risk needs attention, no leakage at low risk does not', ids('attention').includes('f') && !ids('attention').includes('c'));
ok('strategic is its quadrant only', ids('strategic') === 'a');
ok('bottleneck is its quadrant only', ids('bottleneck') === 'b');
ok('leverage is its quadrant, leaking or not', ids('leverage') === 'c,e');
ok('routine is its quadrant, on the risk line or not', ids('routine') === 'd,f');
ok('the four quadrants partition the categories',
  (['strategic', 'bottleneck', 'leverage', 'routine'] as const).reduce((n, q) => n + filterCategoryRows(rows, q).length, 0) === rows.length);
ok('a leaking category needs attention whatever its quadrant',
  filterCategoryRows(rows, 'attention').filter((x) => x.leakInr > 0).length === 2);
ok('a list with nothing leaking or high risk has an empty needs-attention queue',
  filterCategoryRows(rows.filter((x) => x.leakInr === 0 && x.risk < 0.5), 'attention').length === 0);
ok('an empty list stays empty in every queue',
  (['attention', 'strategic', 'bottleneck', 'leverage', 'routine', 'all'] as const).every((q) => filterCategoryRows([], q).length === 0));
done();
