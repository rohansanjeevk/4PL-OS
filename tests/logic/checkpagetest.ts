// What the public invoice check says of a visitor's file before it runs, and its blank sheets (#1621).
import { ok, done } from './_ok';
import { blankRows } from '../../src/check/blank';
import { invoicesRead, leftOut, months, ratesRead } from '../../src/check/understood';
import { guessProspect, PROSPECT_FIELDS, prospectTable } from '../../src/kernel/prospect';
import { guessMapping, missingFields } from '../../src/kernel/sheets';

const t = (s: string) => Date.parse(`${s}T12:00:00+05:30`);
ok('one month', months([t('2026-06-02'), t('2026-06-28')]) === 'June 2026');
ok('months of one year name it once', months([t('2026-11-01'), t('2026-06-28')]) === 'June to November 2026');
ok('two years are both named', months([t('2025-12-01'), t('2026-02-01')]) === 'December 2025 to February 2026');
ok('the month is India’s', months([Date.parse('2026-05-31T20:00:00Z')]) === 'June 2026');

for (const f of ['invoices', 'rates'] as const) {
  const rows = blankRows(f);
  const fields = PROSPECT_FIELDS[f].fields;
  const map = guessMapping(prospectTable(rows, f).headers, fields);
  ok(`the blank ${f} sheet needs no matching: every heading finds its column`, !missingFields(map, fields).length && rows[0].every((h) => Object.values(map).includes(h)), JSON.stringify(map));
  ok(`its example rows are marked`, rows.length === 3 && rows.slice(1).every((r) => /^EXAMPLE \d$/.test(r[0]) && r.length === rows[0].length));
}
// the examples themselves would read cleanly, so they show a visitor what works
const g = guessProspect({ invoices: blankRows('invoices'), rates: blankRows('rates') }, false);
ok('the examples are rows the audit can read', g.lines.length === 2 && g.rates.length === 2 && !g.errors.invoices.length && !g.errors.rates.length, JSON.stringify(g.errors));
ok('invoices in words', invoicesRead({ items: g.lines, errors: [], rows: 2 }) === '1 invoice from 1 carrier, November 2026, with 2 lines.', invoicesRead({ items: g.lines, errors: [], rows: 2 }));
ok('rates in words', ratesRead({ items: g.rates, errors: [], rows: 2 }) === '2 rates from 2 carriers, for 1 route.', ratesRead({ items: g.rates, errors: [], rows: 2 }));
ok('nothing read is said', invoicesRead({ items: [], errors: [], rows: 0 }) === 'No invoice lines could be read.' && ratesRead({ items: [], errors: [], rows: 0 }) === 'No rates could be read.');
const out = leftOut([{ row: 4, msg: 'unreadable date "soon"' }, { row: 4, msg: 'no charge' }, { row: 9, msg: 'unreadable date "later"' }, { row: 7, msg: 'no carrier' }], 2);
ok('rows left out, by reason, each row once, the commonest first', out.join('|') === '2 rows left out: unreadable date (rows 4, 9).|1 row left out: no carrier (row 7).|2 example rows of the blank sheet left out.', out.join('|'));
ok('nothing left out says nothing', !leftOut([], 0).length);
done();
