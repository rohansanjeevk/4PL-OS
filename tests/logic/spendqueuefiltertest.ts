// Freight spend breakdown queue filter (#2028): needs attention is leakage or not matched, by the same
// leakage figure and key each row states; with-leakage and no-leakage partition the list.
import { ok, done } from './_ok';
import { filterSpendGroups, UNMATCHED } from '../../src/kernel/spend';

const g = (key: string, leakInr: number) => ({ key, inr: 1000, leakInr, lines: 1, byMonth: {} });
const groups = [g('MSK', 0), g('VRL', 250), g(UNMATCHED, 0), g('HLC', 1)];
const keys = (q: Parameters<typeof filterSpendGroups>[1]) => filterSpendGroups(groups, q).map((x) => x.key);

ok('all keeps every group in order', keys('all').join() === `MSK,VRL,${UNMATCHED},HLC`);
ok('with leakage is exactly the groups carrying leakage', keys('leakage').join() === 'VRL,HLC');
ok('no leakage is the rest, and the two partition the list', keys('clean').join() === `MSK,${UNMATCHED}` && keys('leakage').length + keys('clean').length === groups.length);
ok('not matched is only the not-matched group', keys('unmatched').join() === UNMATCHED);
ok('needs attention is leakage or not matched', keys('attention').join() === `VRL,${UNMATCHED},HLC`);
ok('a group with leakage that is also not matched appears once in needs attention', filterSpendGroups([g(UNMATCHED, 5)], 'attention').length === 1);
ok('an empty list stays empty in every queue', (['attention', 'leakage', 'unmatched', 'clean', 'all'] as const).every((q) => filterSpendGroups([], q).length === 0));
done();
