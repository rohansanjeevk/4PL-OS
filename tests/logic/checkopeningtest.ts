// The invoice that opens the check page (#1621): the audit itself finds the mistakes on it, four of four kinds, and nothing else.
import { auditProspect, guessProspect } from '@/kernel/prospect';
import { AGREED, check, LINES, SHEETS, TOTAL } from '@/check/practice';
import { next } from '@/check/Opening';
import { ok, done } from './_ok';

const SUM = LINES.slice(0, -1).reduce((t, l) => t + l.amount, 0);
const pack = guessProspect(SHEETS, true);
ok('both sheets are read with no row refused', Object.values(pack.errors).every((e) => !e.length) && pack.lines.length === LINES.length - 1 && pack.rates.length === AGREED.length, JSON.stringify(pack.errors));
const r = auditProspect(pack, Date.UTC(2026, 10, 30));
ok('every line is checked: nothing is left open', r.unchecked.length === 0 && r.queries.length === 0, JSON.stringify([r.unchecked, r.queries]));
const found = await check();
ok('what the page shows is what the audit finds', found.length === r.findings.length && r.findings.every((f) => found.some((m) => m.line === (f.kind === 'arithmetic' ? LINES.length - 1 : f.row - 2) && m.kind === f.kind && m.over === f.recoverable && m.agreed === (f.expected ?? null))));
ok('four mistakes, one of each kind', found.map((f) => f.kind).sort().join() === 'arithmetic,duplicate,nobasis,rate', found.map((f) => `${f.line + 1} ${f.kind} ${f.over}`).join('; '));
ok('at most one finding a line', new Set(found.map((f) => f.line)).size === found.length);
ok('fair: each can be seen from the two papers alone', found.every((f) => {
  const l = LINES[f.line];
  const a = AGREED.find((x) => x.charge === l.charge);
  if (f.kind === 'rate') return !!a && l.amount > a.amount && f.agreed === a.amount && f.over === l.amount - a.amount;
  if (f.kind === 'nobasis') return !a && f.over === l.amount;
  if (f.kind === 'duplicate') return LINES.findIndex((x) => x.charge === l.charge && x.ref === l.ref) < f.line && f.over === l.amount;
  return !l.ref && f.agreed === SUM && f.over === l.amount - f.agreed;
}));
ok('and the lines the audit passes are as agreed', LINES.every((l, i) => found.some((f) => f.line === i) || AGREED.some((a) => a.charge === l.charge && a.amount === l.amount)));
ok('the parts make the whole: with the four put right, the invoice is what was agreed', TOTAL - found.reduce((t, f) => t + f.over, 0) === 2 * AGREED.reduce((t, a) => t + a.amount, 0));
ok('each has a reason in plain words', found.every((f) => f.why.length > 20 && f.why.length < 80 && !/undefined|NaN/.test(f.why)), found.map((f) => f.why).join(' | '));
// the answers follow the papers: with a higher agreed rate, the ocean freight line is right and nothing else changes
const other = auditProspect(guessProspect({ ...SHEETS, rates: SHEETS.rates.map((x) => (x[3] === 'Ocean freight' ? [...x.slice(0, 5), '142000', ...x.slice(6)] : x)) }, true), Date.UTC(2026, 10, 30));
ok('change the agreement and the answers change', other.findings.map((f) => f.kind).sort().join() === 'arithmetic,duplicate,nobasis', other.findings.map((f) => f.kind).join());
// the line under the invoice says what to do next, and never whether a mark is right
ok('nothing is said before the first mark', next(0, 4) === '' && next(0, null) === '');
ok('then how many are left, and that the answer is there', next(1, 4) === '1 marked, 3 to go. Or see the answer now.', next(1, 4));
ok('no number of mistakes before the check has given one', !/to go|wrong/.test(next(2, null)), next(2, null));
ok('too many marks are said to be too many', next(5, 4) === '5 marked, but only 4 are wrong.', next(5, 4));
done();
