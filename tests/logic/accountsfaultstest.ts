// The invoice check on accounts exports (#1636): bills that are right must not be accused. Every file here is made up.
import { auditProspect, guessProspect, PROSPECT_FIELDS, prospectTable, readProspectInvoices } from '../../src/kernel/prospect';
import { guessMapping } from '../../src/kernel/sheets';
import { ok, done } from './_ok';

const t = (text: string) => text.trim().split('\n').map((l) => l.split('|').map((c) => c.trim()));
const RATES = t(`
Supplier|From|To|Rate
Heronsgate Haulage|Hubli|Belgaum|7777`);
const run = (text: string, rates = RATES) => {
  const pack = guessProspect({ invoices: t(text), rates }, false);
  const r = auditProspect(pack, Date.UTC(2026, 11, 28));
  return { r, pack, found: r.findings.map((f) => `${f.invoice} ${f.kind} ${f.recoverable}`).join('; '), asked: r.queries.map((q) => `${q.invoice} ${q.kind} ${q.amount}`).join('; ') };
};
const clean = (name: string, x: ReturnType<typeof run>, lines?: number) =>
  ok(name, !x.found && !x.asked && !x.r.held && !x.pack.errors.invoices.length && (lines == null || x.pack.lines.length === lines), JSON.stringify([x.found, x.asked, x.r.held, x.pack.errors.invoices, x.pack.lines.map((l) => [l.charge, l.amount])]));

// ---- 1. a total with tax in it, against lines without ----
clean('tax and total repeated on every line of a bill count once', run(`
Supplier|Bill No|Bill Date|Item|Amount|Tax|Bill Total
Heronsgate Haulage|H-1|03/11/2026|Freight|1000|75|1575
Heronsgate Haulage|H-1|03/11/2026|Loading charges|500|75|1575
Heronsgate Haulage|H-2|05/11/2026|Freight|2000|110|2310
Heronsgate Haulage|H-2|05/11/2026|Loading charges|200|110|2310`), 6);
const hidden = run(`
Supplier|Bill No|Bill Date|Item|Amount|Bill Total
Heronsgate Haulage|H-1|03/11/2026|Freight|1000|1575
Heronsgate Haulage|H-1|03/11/2026|Loading charges|500|1575
Heronsgate Haulage|H-2|05/11/2026|Freight|2000|2596
Heronsgate Haulage|H-2|05/11/2026|Loading charges|200|2596`);
clean('a total that holds tax the file never shows is not a finding', hidden);
ok('and the report says the totals could not be checked', hidden.r.coverage.some((c) => /bill totals could not be checked/.test(c)), hidden.r.coverage.join(' '));
clean('tax under a heading we do not know is known by its amounts', run(`
Supplier|Bill No|Bill Date|Item|Amount|Output Levy|Bill Total
Heronsgate Haulage|H-1|03/11/2026|Freight|1000|180|1180
Heronsgate Haulage|H-2|05/11/2026|Freight|2000|360|2360
Heronsgate Haulage|H-3|06/11/2026|Freight|3000|540|3540`), 6);
clean('a register with charges in columns and tax only in the total', run(`
Supplier|Bill No|Bill Date|Freight|Loading|Total
Heronsgate Haulage|H-1|03/11/2026|1000|500|1770
Heronsgate Haulage|H-2|05/11/2026|2000|200|2596
Heronsgate Haulage|H-3|08/11/2026|4000|200|4956`));
const wrong = run(`
Supplier|Bill No|Bill Date|Item|Amount|Tax|Bill Total
Heronsgate Haulage|H-1|03/11/2026|Freight|1000|75|1575
Heronsgate Haulage|H-1|03/11/2026|Loading charges|500|75|1575
Heronsgate Haulage|H-2|05/11/2026|Freight|2000|110|2710
Heronsgate Haulage|H-2|05/11/2026|Loading charges|200|110|2710
Heronsgate Haulage|H-3|07/11/2026|Freight|3000|150|3150`);
ok('a total that is really wrong is still found, for the difference', wrong.found === 'H-2 arithmetic 400' && !wrong.r.held, wrong.found);

// ---- 2. an entry, its reversal and its re-entry are one bill ----
for (const [name, rows] of [
  ['with a minus in front', ['900', '-900', '900']],
  ['with the minus behind', ['900.00', '900.00-', '900.00']],
  ['in brackets', ['900', '(900)', '900']],
  ['where bills are the negative side', ['-900', '900', '-900']],
  ['marked Cr and Dr', ['900 Cr', '900 Dr', '900 Cr']],
] as const) {
  const other = /^-|Cr/.test(rows[0]) ? (/Cr/.test(rows[0]) ? '700 Cr' : '-700') : '700';
  for (const dates of [['03/11/2026', '03/11/2026', '03/11/2026'], ['03/11/2026', '10/11/2026', '11/11/2026']]) {
    const x = run(`Supplier|Bill No|Bill Date|Amount\n${rows.map((a, i) => `Heronsgate Haulage|A7|${dates[i]}|${a}`).join('\n')}\nHeronsgate Haulage|A8|04/11/2026|${other}\nHeronsgate Haulage|A9|05/11/2026|${other}`);
    clean(`an entry, its reversal and its re-entry ${name}, ${dates[0] === dates[1] ? 'one day' : 'three days'}`, x, 5);
    ok(`and one bill of 900 is left (${name})`, x.r.billedInr === 2300 && x.r.counts.invoices === 3 && x.r.coverage.some((c) => /reversed/.test(c)), `${x.r.billedInr} ${x.r.counts.invoices} ${x.r.coverage.join(' ')}`);
  }
}
const twice = run(`
Supplier|Bill No|Bill Date|Amount
Heronsgate Haulage|A7|03/11/2026|900
Heronsgate Haulage|A7|10/11/2026|-900
Heronsgate Haulage|A7|11/11/2026|900
Heronsgate Haulage|A7|20/11/2026|900
Heronsgate Haulage|A8|21/11/2026|700`);
ok('entered twice more after the reversal, one of them is a repeat', twice.found === 'A7 duplicate 900', twice.found);
clean('payments are not bills', run(`
Supplier|Voucher Type|Voucher No|Date|Amount
Heronsgate Haulage|Purchase|11|03/11/2026|900
Heronsgate Haulage|Purchase|12|04/11/2026|900
Heronsgate Haulage|Payment|11|20/11/2026|1800
Heronsgate Haulage|Purchase|13|21/11/2026|650`), 3);

// ---- 3. a column is judged by what it holds ----
const swapped = `
Supplier|Ref|Invoice|Date
Heronsgate Haulage|HH/41|640.00|03/11/2026
Heronsgate Haulage|HH/42|640.00|06/11/2026
Heronsgate Haulage|HH/43|815.50|09/11/2026`;
clean('a column of amounts headed Invoice is not the bill number', run(swapped), 3);
ok('the amounts and numbers are read from the right columns', run(swapped).pack.lines.map((l) => `${l.invoice} ${l.amount}`).join() === 'HH/41 640,HH/42 640,HH/43 815.5', run(swapped).pack.lines.map((l) => `${l.invoice} ${l.amount}`).join());
const read = (text: string) => { const rows = t(text); return readProspectInvoices(rows, guessMapping(prospectTable(rows, 'invoices').headers, PROSPECT_FIELDS.invoices.fields)); };
ok('the page is told which column gave the bill number, by the file’s own heading', read(swapped).readAs?.billNumber === 'Ref' && read('Supplier|Bill No|Bill Date|Particulars|Amount\nHeronsgate Haulage|B1|03/11/2026|Freight|100').readAs?.billNumber === 'Bill No', JSON.stringify(read(swapped).readAs));

const counted = read('No|Supplier|Ref|Date|Amount\n1|Heronsgate Haulage|HH/1|03/11/2026|500\n2|Heronsgate Haulage|HH/2|04/11/2026|600\n3|Heronsgate Haulage|HH/3|05/11/2026|700');
ok('a column that counts the rows is not the bill number', counted.readAs?.billNumber === 'Ref' && counted.items.map((x) => x.invoice).join() === 'HH/1,HH/2,HH/3', JSON.stringify(counted.readAs));

// ---- the guard: one kind of finding on more than a quarter of the bills, and more than three ----
const many = (n: number, bad: number) => `Supplier|Bill No|Bill Date|LR No|From|To|Particulars|Amount\n${Array.from({ length: n }, (_, i) => `Heronsgate Haulage|G-${i}|03/11/2026|LR${500 + i}|Hubli|Belgaum|Freight|${i < bad ? 8800 : 7777}`).join('\n')}`;
const half = run(many(10, 5));
ok('freight above the rate on half the bills is asked about, not claimed', !half.found && half.r.recoverableInr === 0 && half.r.queries.length === 1 && half.r.queries[0].kind === 'odd' && half.r.queries[0].amount === 0 && /5 of 10 bills/.test(half.r.queries[0].why) && !half.r.held, JSON.stringify(half.r.queries));
ok('on a quarter of them it is claimed', run(many(16, 4)).r.findings.length === 4 && !run(many(16, 4)).asked);
ok('and on three of a few bills', run(many(5, 3)).r.findings.length === 3);
const constant = run(`Supplier|Bill No|Bill Date|Amount\n${Array.from({ length: 8 }, (_, i) => `Heronsgate Haulage|${i % 2 ? 'NORTH' : 'SOUTH'}|${10 + i}/11/2026|${500 + i * 10}`).join('\n')}`);
ok('a bill number that repeats across the file is asked about, naming the column', !constant.found && constant.r.queries.some((q) => q.kind === 'odd' && /bill number/.test(q.why)), JSON.stringify([constant.found, constant.r.queries]));
done();
