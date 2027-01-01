// Data quality queue filter (#1894): poor / not poor / not scored yet / all partition the score
// list, using the same POOR threshold as the header count; exactly POOR is not poor, and an
// unscored row is never counted as poor.
import { ok, done } from './_ok';
import { filterScores, POOR } from '../../src/kernel/dataquality';

const rows = [
  { key: 'worst', score: 41.2 },
  { key: 'just-under', score: POOR - 0.1 },
  { key: 'exactly', score: POOR },
  { key: 'good', score: 100 },
  { key: 'unscored', score: null },
];
const keys = (q: Parameters<typeof filterScores>[1]) => filterScores(rows, q).map((x) => x.key).join(',');

ok('poor is strictly under the threshold', keys('poor') === 'worst,just-under');
ok('exactly the threshold is not poor', keys('ok') === 'exactly,good');
ok('no score yet is its own queue, never poor', keys('unscored') === 'unscored');
ok('all keeps every row in order', keys('all') === 'worst,just-under,exactly,good,unscored');
ok('the three queues partition the list', filterScores(rows, 'poor').length + filterScores(rows, 'ok').length + filterScores(rows, 'unscored').length === rows.length);
ok('an empty list filters to empty', filterScores([], 'poor').length === 0 && filterScores([], 'all').length === 0);

done();
