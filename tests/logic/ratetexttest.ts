// A rate with its range (#285): the client report pack shows every on-time rate through rateText, which
// gives the share, the count and the catalogue's 95% Wilson range.
import { ok, done } from './_ok';
import { rateText, wilson } from '../../src/kernel/metrics';

const t = rateText(46, 50);
const [lo, hi] = wilson(46, 50);
ok('share, count and range', t === `92% (46 of 50; likely range ${Math.round(lo * 100)} to ${Math.round(hi * 100)}%)`, t);
ok('range brackets the share', lo < 0.92 && hi > 0.92);
ok('nothing counted says so', rateText(0, 0) === '— (none counted)', rateText(0, 0));
const all = rateText(3, 3);
ok('100% still has a range below it', /^100% \(3 of 3; likely range \d+ to 100%\)$/.test(all) && !all.includes('likely range 100 to'), all);
const none = rateText(0, 4);
ok('0% still has a range above it', /^0% \(0 of 4; likely range 0 to \d+%\)$/.test(none) && !none.endsWith('0 to 0%)'), none);
ok('few counted gives a wide range', (() => { const [a, b] = wilson(1, 2); return b - a > 0.5; })());
done();
