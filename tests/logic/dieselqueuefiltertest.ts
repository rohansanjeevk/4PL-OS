// The Diesel prices queue filter (#1992): each week is compared with the previous recorded week, so a
// missing calendar week invents no movement; the first recorded week is steady, never rose or fell.
import { ok, done } from './_ok';
import { filterDieselWeeks, type DieselQueue } from '../../src/kernel/surcharges';

const W = 7 * 864e5;
const wk = (n: number, inrPerL: number) => ({ weekStart: n * W, inrPerL });
// newest first, as the screen lists them; week 3 is missing, so week 4 compares with week 2
const rows = [wk(5, 94), wk(4, 92), wk(2, 93), wk(1, 93), wk(0, 90)];
const weeks = (q: DieselQueue) => filterDieselWeeks(rows, q).map((r) => r.weekStart / W).join(',');

ok('all weeks shows every row in the order given', weeks('all') === '5,4,2,1,0');
ok('rose is dearer than the previous recorded week', weeks('rose') === '5,1');
ok('fell is cheaper than the previous recorded week, across the missing week', weeks('fell') === '4');
ok('steady is level with the previous recorded week, or the first recorded', weeks('steady') === '2,0');
ok('the first recorded week is never rose or fell', !weeks('rose').includes('0') && !weeks('fell').includes('0'));
ok('rose, fell and steady partition the list', ['rose', 'fell', 'steady'].reduce((n, q) => n + filterDieselWeeks(rows, q as DieselQueue).length, 0) === rows.length);
ok('an empty list stays empty in every queue', (['rose', 'fell', 'steady', 'all'] as const).every((q) => filterDieselWeeks([], q).length === 0));
done();
