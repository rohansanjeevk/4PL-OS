// The Waterline's invoice scene (#1506): the two levels are the two prices of priceSteps, to the paisa, and there is a load line
// only where the freight itself has a contract price.
import type { InvoiceState, LineMatch, LineStatus } from '@/kernel/audit';
import { invoiceLevels, priceSteps } from '@/kernel/moneyflow';
import { layoutHull, roundStep } from '@/ui/viz/hullLayout';
import { ok, done } from './_ok';

type L = [LineMatch['code'], LineStatus, number, number | undefined];
const inv = (lines: L[], total?: number) => {
  const matches = lines.map(([code, status, amount, expected], i) => ({ n: i + 1, code, description: code, ref: 'R', amount, status, expected, variance: 0, why: `why ${i + 1}` }) as LineMatch);
  return { ccy: 'INR', lines: matches, matches, total: total ?? matches.reduce((a, m) => a + m.amount, 0) } as unknown as InvoiceState;
};
const cases: [string, InvoiceState][] = [
  ['over', inv([['BASE', 'over', 1900, 1750], ['FUEL', 'ok', 120, 120], ['OTHER', 'unexpected', 300, 0], ['STORAGE', 'over', 255, 85], ['DOC', 'ok', 50, 50]])],
  ['paise that floating point cannot hold', inv([['BASE', 'over', 1200.337, 1000.1], ['FUEL', 'ok', 0.1, 0.2], ['TAX', 'pass', 216.06, undefined]])],
  ['under', inv([['BASE', 'under', 900, 1000]])],
  ['as agreed', inv([['BASE', 'ok', 14717, 14717]])],
  ['a total its lines do not come to', inv([['BASE', 'ok', 1000, 1000]], 1100)],
];
for (const [name, i] of cases) {
  const l = invoiceLevels(i);
  const p = priceSteps(i);
  ok(`${name}: billed and agreed are those of the price steps`, l.billed === Math.round(p.billed * 100) && l.agreed === Math.round(p.contract * 100), JSON.stringify(l));
  const H = layoutHull(l, 172);
  ok(`${name}: the water is over the line only when more was billed than agreed`, Math.sign(l.billed - l.agreed!) === Math.sign(Math.round((H.load! - H.water) * 1e6)));
  ok(`${name}: both levels are in the picture`, [H.water, H.load!].every((y) => y > 8 && y < 164), `${H.water} ${H.load}`);
  ok(`${name}: the marks are round amounts, at their own height`, H.marks.length >= 3 && H.marks.length <= 14 && H.marks.every((m) => Math.abs(H.y(m.cents) - m.y) < 1e-6), String(H.marks.length));
}
ok('the example of the design: $620 over', ((l) => l.billed - l.agreed! === 62000)(invoiceLevels(cases[0][1])));

const none: [string, InvoiceState, string][] = [
  ['freight with no rate card or tender', inv([['BASE', 'no-evidence', 1900, undefined], ['DOC', 'ok', 50, 50]]), 'why 1'],
  ['freight matched to no shipment', inv([['BASE', 'unmatched', 1900, undefined]]), 'why 1'],
  ['one of two freight lines has no price', inv([['BASE', 'ok', 100, 100], ['BASE', 'no-evidence', 90, undefined]]), 'why 2'],
  ['a duplicate', inv([['BASE', 'duplicate', 800, undefined]]), 'why 1'],
  ['freight accepted by a person without a contract', inv([['BASE', 'accepted', 800, undefined]]), 'why 1'],
  ['tax alone', inv([['TAX', 'pass', 180, undefined]]), 'No charge on it has a contract price'],
];
for (const [name, i, why] of none) {
  const l = invoiceLevels(i);
  ok(`${name}: no agreed price, and it says why`, l.agreed === null && l.why === why, JSON.stringify(l));
  ok(`${name}: no load line`, layoutHull(l, 172).load === null);
}
ok('round amounts', [3, 12, 21, 99].map(roundStep).join() === '5,20,50,100');
done();
