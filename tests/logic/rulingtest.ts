// Engraved Ledger's invoice scene (#1506): the bands on a charge, counted, are the money over its agreement, and a charge with
// nothing to hold it against has no bands at all.
import type { LineMatch, LineStatus } from '@/kernel/audit';
import { lines, rulings, ROWS } from '@/ui/viz/rulingLayout';
import { ok, done } from './_ok';

const inv = (rows: [LineStatus, number, number | undefined][]) => ({ matches: rows.map(([status, amount, expected], i) => ({ n: i + 1, code: 'OTHER', description: `Charge ${i + 1}`, ref: 'R', amount, status, expected, variance: 0, why: '' }) as LineMatch) });
const R = rulings(inv([['over', 1900, 1750], ['ok', 120, 120], ['unexpected', 300, 0], ['over', 255, 85], ['ok', 50, 50]]));
ok('the example of the design: one band for each $50', R.unit === 5000 && R.rows.length === 5 && !R.rest && !R.more);
for (const w of [508, 124]) {
  const L = R.rows.map((r) => lines(r, R.unit, w));
  ok(`${w} px: the bands are the difference`, L.map((x) => +x.bands.toFixed(3)).join() === '3,0,6,3.4,0', L.map((x) => x.bands).join());
  ok(`${w} px: a match is the very same lines`, [1, 4].every((i) => L[i].agreed.join() === L[i].billed.join()));
  ok(`${w} px: one line more for each band`, L[0].billed.length === L[0].agreed.length + 3 && L[2].billed.length === L[2].agreed.length + 6);
  ok(`${w} px: every line is on the strip`, L.every((x) => [...x.agreed, ...x.billed].every((v) => v >= 0 && v < w)));
}
const under = rulings(inv([['under', 900, 1000]]));
ok('under the agreement: fewer lines, and the bands still count it', ((L) => L.billed.length < L.agreed.length && Math.abs(L.bands * under.unit - 10000) < 1)(lines(under.rows[0], under.unit, 508)));
const odd = rulings(inv([['no-evidence', 400, undefined], ['duplicate', 800, undefined], ['pass', 90, undefined], ['included', 70, undefined]]));
ok('not checked or billed twice: no agreed amount, no bands', odd.rows.filter((r) => r.agreed === null).length === 2 && odd.rows.filter((r) => r.agreed === null).every((r) => lines(r, odd.unit, 508).bands === 0 && !lines(r, odd.unit, 508).agreed.length));
ok('billed twice is told from not checked', odd.rows.map((r) => r.twice).join() === 'false,true,false');
ok('tax passed through has no row', odd.rows.length === 3 && !odd.rows.some((r) => r.n === 3));
const long = rulings(inv([['ok', 10, 10], ['ok', 20, 20], ['ok', 30, 30], ['ok', 40, 40], ['ok', 50, 50], ['ok', 60, 60], ['over', 500, 100], ['no-evidence', 5, undefined]]));
ok('a long invoice: what differs has a row, the rest is counted, and the order is the invoice\'s', long.rows.length === ROWS && long.rows.map((r) => r.n).join() === '1,2,3,7,8' && long.rest === 3 && long.more === 0, long.rows.map((r) => r.n).join());
done();
