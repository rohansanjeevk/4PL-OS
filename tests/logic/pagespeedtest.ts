// #1665: page speed at 10,000 shipments. My work and Client billing draw the first 50 rows
// (counts/totals still use every row); Analytics' window moves on the coarse 5-minute clock,
// so the 20-second tick does not recompute every figure.
import { ok, done } from './_ok';
import { analyticsWindow } from '../../src/kernel/analytics';
import { firstRows } from '../../src/kernel/work';

const rows = Array.from({ length: 10_000 }, (_, i) => i);
ok('first 50 drawn, order kept', firstRows(rows, 50, false).length === 50 && firstRows(rows, 50, false)[49] === 49);
ok('show all draws every row', firstRows(rows, 50, true).length === 10_000);
ok('short lists untouched', firstRows([1, 2], 50, false).join() === '1,2');

const t0 = Date.UTC(2026, 11, 29, 8, 32, 40);
const a = analyticsWindow('30', t0);
ok('window ends at the end of the coarse slot', a.to === Date.UTC(2026, 11, 29, 8, 35) && a.from === a.to - 30 * 864e5);
ok('anything recorded up to now is inside the window', a.to > t0 && analyticsWindow('30', a.to - 1).to === a.to);
ok('same window across 20-second ticks in the slot', analyticsWindow('30', t0 + 20_000).to === a.to && analyticsWindow('30', t0 + 100_000).from === a.from);
ok('next slot moves the window once', analyticsWindow('30', t0 + 300_000).to === a.to + 300_000);
const mtd = analyticsWindow('mtd', t0);
ok('month to date starts on the first', new Date(mtd.from).getDate() === 1 && mtd.to === a.to);
done();
