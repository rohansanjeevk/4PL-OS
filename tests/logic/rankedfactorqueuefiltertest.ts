// What explains it ranked factors queue filter (#2070): needs attention is every factor without a
// clear effect; clear, not clear, cannot be told apart and no comparison partition the list, in the
// row's own order (cannot be told apart first).
import { ok, done } from './_ok';
import { filterRankedFactors, type FactorResult, type RankedFactorQueue } from '../../src/kernel/factors';

const level = (clear: boolean) => ({ key: 'x', label: 'X', n: 10, effect: 1, clear });
const row = (id: string, strongest: FactorResult['strongest'], apartFrom?: string) => ({ id, strongest, apartFrom });
const rows = [
  row('carrier', level(true)),
  row('lane', level(false)),
  row('weekday', null, 'Lane'),
  row('size', null),
  row('mode', level(true), 'Lane'),
];
const ids = (q: RankedFactorQueue) => filterRankedFactors(rows, q).map((r) => r.id).join(',');

ok('all factors is every factor, in order', ids('all') === 'carrier,lane,weekday,size,mode');
ok('needs attention is every factor without a clear effect', ids('attention') === 'lane,weekday,size,mode');
ok('clear effect is the clearest effect clear, and not told apart', ids('clear') === 'carrier');
ok('not clear is a clearest effect whose range includes zero', ids('unclear') === 'lane');
ok('cannot be told apart wins over a clear strongest, as the row states', ids('apart') === 'weekday,mode');
ok('no comparison is no strongest and not told apart', ids('nocomparison') === 'size');
ok(
  'clear, not clear, apart and no comparison partition the list',
  (['clear', 'unclear', 'apart', 'nocomparison'] as const).reduce((n, q) => n + filterRankedFactors(rows, q).length, 0) === rows.length,
);
ok('needs attention and clear partition the list', filterRankedFactors(rows, 'attention').length + filterRankedFactors(rows, 'clear').length === rows.length);
ok('an empty list stays empty in every queue', (['attention', 'clear', 'unclear', 'apart', 'nocomparison', 'all'] as const).every((q) => filterRankedFactors([], q).length === 0));

done();
