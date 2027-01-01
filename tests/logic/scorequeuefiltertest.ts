// Prediction quality scorecard queue filter (#2098): queues mean what each scorecard line already states.
import { ok, done } from './_ok';
import { filterScoreRows, type ScoreQueue } from '../../src/kernel/predscore';

const line = (value: number | null, hi: number | null, claims: number | undefined, open: number, unknown: number, refused: number) => ({
  row: { claims },
  score: { k: 0, n: 0, value, lo: value == null ? null : Math.max(0, value - 0.1), hi, few: value == null },
  open,
  unknown,
  refused: { n: refused, well: 0, badly: 0, unknown: 0 },
});
const rows = [
  line(0.9, 0.97, undefined, 0, 0, 0), // rated, nothing waiting or refused
  line(null, null, undefined, 2, 0, 0), // no rate yet, outcome not known
  line(0.6, 0.72, 0.8, 0, 1, 0), // a stated range held below its claim, outcome not known
  line(0.75, 0.8, 0.8, 0, 0, 3), // held range reaching its claim exactly, refused
  line(null, null, 0.8, 0, 0, 1), // no rate yet and refused
];
const idx = (q: ScoreQueue) => filterScoreRows(rows, q).map((r) => rows.indexOf(r)).join(',');
ok('all keeps every line in order', idx('all') === '0,1,2,3,4');
ok('needs attention is no rate yet or held below the claim', idx('attention') === '1,2,4');
ok('with a rate', idx('rated') === '0,2,3');
ok('no rate yet', idx('unrated') === '1,4');
ok('with a rate and no rate yet partition the lines', filterScoreRows(rows, 'rated').length + filterScoreRows(rows, 'unrated').length === rows.length);
ok('outcome not known counts open and unknown', idx('waiting') === '1,2');
ok('refused by a person', idx('refused') === '3,4');
ok('no lines, no queue entries', filterScoreRows([], 'attention').length === 0);
done();
