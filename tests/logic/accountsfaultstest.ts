// The invoice check on accounts exports (#1636): bills that are right must not be accused. Every file here is made up.
import { auditProspect, countBills, guessProspect, headline, PROSPECT_FIELDS, prospectColumns, prospectMissing, prospectTable, readProspectInvoices, reportSheets } from '../../src/kernel/prospect';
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
const many = (n: number, bad: number) => `Supplier|Bill No|Bill Date|Trips|Rate|Amount\n${Array.from({ length: n }, (_, i) => `Heronsgate Haulage|G-${i}|03/11/2026|2|${300 + i}|${2 * (300 + i) + (i < bad ? 90 : 0)}`).join('\n')}`;
const half = run(many(10, 5));
ok('sums that are wrong on half the bills are asked about, not claimed', !half.found && half.r.recoverableInr === 0 && half.r.queries.filter((q) => q.kind === 'odd' && q.amount === 0 && /5 of 10 bills/.test(q.why)).length === 1 && !half.r.held, JSON.stringify([half.found, half.r.queries]));
ok('on a quarter of them they are claimed', run(many(16, 4)).r.findings.length === 4 && !run(many(16, 4)).r.queries.some((q) => q.kind === 'odd'), run(many(16, 4)).found);
ok('and on three of a few bills', run(many(5, 2)).r.findings.length === 2 && run(many(7, 3)).r.findings.length === 3);

// ---- above the agreed rate on most bills is what an old rate looks like: the amount stands, with the dates to check ----
const agreed = t('Supplier|From|To|Charge|Rate\nHeronsgate Haulage|Hubli|Belgaum|Freight|5000\nHeronsgate Haulage|Hubli|Gadag|Freight|3000\nHeronsgate Haulage|Hubli|Belgaum|Loading|200');
const loads = (bills: [string, number, number?][]) => run(`Supplier|Bill No|Bill Date|LR No|From|To|Freight|Loading\n${bills.map(([to, f, l], i) => `Heronsgate Haulage|D-${i}|03/11/2026|LR${700 + i}|Hubli|${to}|${f}|${l ?? 0}`).join('\n')}`, agreed);
const old = loads([['Belgaum', 5400], ['Gadag', 3240], ['Belgaum', 5400], ['Gadag', 3240], ['Belgaum', 5400], ['Gadag', 3000], ['Belgaum', 5000]]);
ok('8% above the rate on five of seven bills is claimed in full', old.r.findings.length === 5 && old.r.recoverableInr === 3 * 400 + 2 * 240 && !old.r.held && !old.r.queries.length, `${old.found} ${JSON.stringify(old.r.queries)}`);
ok('beside it: how many bills, to check the dates, and the one percentage', old.r.common?.length === 1 && old.r.common[0].kind === 'rate' && old.r.common[0].pct === 8 && old.r.common[0].text === 'On 5 of 7 bills. Check that these rates were in force on those dates. The difference is about 8% on most of them, which points to an old rate or a fuel clause.', JSON.stringify(old.r.common));
ok('the workbook says it beside the amount too', JSON.stringify(reportSheets(old.r, 'Made-up exporter')[0].rows).includes('On 5 of 7 bills.') && old.r.coverage.some((c) => /on 5 of 7 bills/.test(c)));
const mixed = loads([['Belgaum', 5400], ['Gadag', 3600], ['Belgaum', 6900], ['Gadag', 3950], ['Belgaum', 7600], ['Gadag', 3000]]);
ok('with no one percentage, none is named', mixed.r.common?.[0]?.pct == null && !/%/.test(mixed.r.common?.[0]?.text ?? '%') && mixed.r.findings.length === 5, JSON.stringify(mixed.r.common));
const extra = loads([['Belgaum', 5000, 260], ['Belgaum', 5000, 260], ['Belgaum', 5000, 260], ['Belgaum', 5000, 260], ['Belgaum', 5000, 200]]);
ok('an agreed charge billed above its price is the same', extra.r.findings.length === 4 && extra.r.common?.[0]?.kind === 'surcharge' && extra.r.recoverableInr === 240, `${extra.found} ${JSON.stringify(extra.r.common)}`);
ok('on three bills or fewer, or a small part of many, nothing is said', !loads([['Belgaum', 5400], ['Belgaum', 5400], ['Belgaum', 5400]]).r.common && !loads(Array.from({ length: 20 }, (_, i): [string, number] => ['Belgaum', i < 4 ? 5400 : 5000])).r.common);
ok('twice the rate on most bills is still held back, as is half', !!loads(Array.from({ length: 6 }, (): [string, number] => ['Belgaum', 10400])).r.held && !!loads(Array.from({ length: 6 }, (): [string, number] => ['Belgaum', 2400])).r.held);

const constant = run(`Supplier|Bill No|Bill Date|Amount\n${Array.from({ length: 8 }, (_, i) => `Heronsgate Haulage|${i % 2 ? 'NORTH' : 'SOUTH'}|${10 + i}/11/2026|${500 + i * 10}`).join('\n')}`);
ok('a bill number that repeats across the file is asked about, naming the column', !constant.found && constant.r.queries.some((q) => q.kind === 'odd' && /bill number/.test(q.why)), JSON.stringify([constant.found, constant.r.queries]));

// ---- what the file is, when it is not a list of bills ----
const told = (text: string) => read(text).errors.map((e) => e.msg).join(' ');
ok('an estimate is called one, even with every column there', /^This looks like an estimate or a quotation\..*Purchase Register/.test(told('Estimate for November\nSupplier|Bill No|Bill Date|Amount\nHeronsgate Haulage|E1|03/11/2026|500')));
ok('a ledger with no bill numbers is called one', /^This looks like a ledger\..*no supplier bill numbers/.test(told('Heronsgate Haulage\nLedger account\nDate|Particulars|Debit|Credit|Balance\n03/11/2026|Freight for the month||500|500')) && read('Date|Particulars|Debit|Credit|Balance\n03/11/2026|Freight||500|500').notBills?.looksLike === 'a ledger');
ok('a statement is called one', /^This looks like a statement of account\./.test(told('Statement of account\nParty|0-30|31-60|Total\nHeronsgate Haulage|500|200|700')));
ok('a word in a description does not make a bill an estimate', read('Supplier|Bill No|Bill Date|Particulars|Amount\nHeronsgate Haulage|E1|03/11/2026|Freight as per estimate|500').items.length === 1);
ok('a register with a voucher number beside debit and credit is read as bills', read('Supplier|Voucher No|Date|Debit|Credit|Amount\nHeronsgate Haulage|11|03/11/2026||500|500').items.length === 1);

// ---- finding nothing is not a clean bill of health when no price was checked ----
const bare = run('Supplier|Bill No|Bill Date|Amount\nHeronsgate Haulage|B1|03/11/2026|500\nHeronsgate Haulage|B2|05/11/2026|700');
ok('only repeats could be looked for, and the first line says so', bare.r.cannotSay === 'We could only look for repeats in these 2 bills. No price was checked, so this doesn’t say the bills are right.' && headline(bare.r) === bare.r.cannotSay, bare.r.cannotSay);
const taxed = run('Supplier|Bill No|Bill Date|Taxable Value|IGST|Invoice Value\nHeronsgate Haulage|B1|03/11/2026|500|90|590');
ok('with the tax there, it says the tax was checked', /^We could only look for repeats in this bill, check the tax on it and add up the total on it\./.test(taxed.r.cannotSay ?? ''), taxed.r.cannotSay);
const priced = run('Supplier|Bill No|Bill Date|LR No|From|To|Particulars|Amount\nHeronsgate Haulage|B1|03/11/2026|LR501|Hubli|Belgaum|Freight|7777');
ok('a file whose prices were checked says nothing of the kind, nor one with a finding', !priced.r.cannotSay && !twice.r.cannotSay && !old.r.cannotSay && /^We could only look for repeats in these 10 bills and check quantity times rate on all of them\./.test(half.r.cannotSay ?? ''), JSON.stringify([priced.r.cannotSay, half.r.cannotSay]));

// ---- one count of bills, and one line is one line ----
for (const [name, x] of [['a bill sent twice', twice], ['a reversal', run('Supplier|Bill No|Bill Date|Amount\nHeronsgate Haulage|A7|03/11/2026|900\nHeronsgate Haulage|A7|03/11/2026|-900\nHeronsgate Haulage|A8|04/11/2026|700')], ['plain bills', bare]] as const)
  ok(`the page and the report count the same bills: ${name}`, countBills(x.pack.lines) === x.r.counts.invoices, `${countBills(x.pack.lines)} ${x.r.counts.invoices}`);
const everyWord = [priced, bare, taxed, wrong, twice].map((x) => JSON.stringify([x.r.coverage, x.r.lineErrors.text, x.r.queries.map((q) => q.why)])).join(' ');
ok('no count says "1 lines" or the like', !/\b1 (?:lines|rows|invoices|bills|carriers|rates|entries|agreed rates|invoice lines)\b|\b1 were\b/.test(everyWord) && /1 line was checked/.test(priced.r.coverage.join(' ')), everyWord.match(/\b1 \w+s\b/)?.[0]);

// ---- the drop-downs hold the file's own headings ----
const own = (text: string) => { const rows = t(text); return { rows, ...prospectColumns(rows, 'invoices'), missing: (m: Record<string, string>) => prospectMissing(rows, 'invoices', m) }; };
const reg = own('Supplier|Bill No|Bill Date|Route|Basic Freight|Loading|CGST|SGST|Bill Amount\nHeronsgate Haulage|B1|03/11/2026|Hubli to Belgaum|7777|100|708.93|708.93|9294.86');
ok('every heading of a register is there, unchanged and in its place', reg.headers.join('|') === 'Supplier|Bill No|Bill Date|Route|Basic Freight|Loading|CGST|SGST|Bill Amount', reg.headers.join('|'));
ok('the columns found are shown under those headings, and nothing is missing', reg.map.carrier === 'Supplier' && reg.map.origin === 'Route' && reg.map.total === 'Bill Amount' && !reg.missing(reg.map).length && readProspectInvoices(reg.rows, reg.map).items.length === 4, JSON.stringify(reg.map));
const chose = readProspectInvoices(reg.rows, { ...reg.map, amount: 'Basic Freight' });
ok('another amount column chosen by a person is used', chose.items.length === 1 && chose.items[0].amount === 7777, JSON.stringify([chose.items, chose.errors]));
ok('and a wrong one is refused by its own heading', readProspectInvoices(reg.rows, { ...reg.map, charge: 'Bill No' }).refused?.column === 'Bill No');

// ---- two rows of headings ----
const twoRows = own('Supplier|Bill|||Consignment||Amount|\n|No|Date||Day|Ref|Basic|Tax\nHeronsgate Haulage|B1|03/11/2026||02/11/2026|LR501|1000|50\nHeronsgate Haulage|B2|05/11/2026||04/11/2026|LR502|2000|100');
ok('a group and its columns are joined, and each can be chosen', ['Bill No', 'Date', 'Consignment Day', 'Ref'].every((h) => twoRows.headers.includes(h)) && new Set(twoRows.headers).size === twoRows.headers.length && !twoRows.missing(twoRows.map).length, twoRows.headers.join('|'));
const twoRead = readProspectInvoices(twoRows.rows, twoRows.map);
ok('and the bills under them are read from the right rows', twoRead.items.filter((x) => x.code !== 'TAX').map((x) => `${x.row} ${x.invoice} ${x.ref} ${x.amount}`).join() === '3 B1 LR501 1000,4 B2 LR502 2000', JSON.stringify([twoRead.errors, twoRead.items.map((x) => [x.row, x.invoice, x.ref, x.amount])]));

// ---- short and software headings ----
for (const [name, head] of [
  ['short forms', 'Supp|Inv#|Dt|Amt'],
  ['short forms with dots', 'Party|Inv. No.|Inv. Dt.|Inv. Amt.'],
  ['SAP field names', 'NAME1|XBLNR|BLDAT|DMBTR'],
  ['SAP short texts', 'Vendor|Reference|Doc. Date|Amt in loc.cur.'],
  ['SAP long texts', 'Name of Vendor|Reference Document Number|Document Date|Amount in Local Currency'],
  ['Tally', 'Party A/c Name|Supplier Inv. No.|Vch Dt|Debit Amt'],
  ['an ERP', 'Creditor Name|Vendor Ref|Invoice Dt|Net Value'],
] as const) {
  const x = read(`${head}\nHeronsgate Haulage|B1|03/11/2026|500.00\nHeronsgate Haulage|B2|05/11/2026|700.00`);
  ok(`${name} are read: ${head}`, x.items.map((i) => `${i.carrier} ${i.invoice} ${i.amount}`).join() === 'Heronsgate Haulage B1 500,Heronsgate Haulage B2 700', JSON.stringify([x.errors, x.items.length, x.readAs]));
}
ok('a list with none of it is still refused', !read('Name|City|Phone\nHeronsgate|Hubli|99').items.length);

// ---- one number written two ways ----
const ways = run('Supplier|Bill No|Bill Date|Amount\nHeronsgate Haulage|AB/07/0031|03/11/2026|500\nHeronsgate Haulage|AB-07-31|09/11/2026|500\nHeronsgate Haulage|AB/07/0032|10/11/2026|500\nHeronsgate Haulage|AB/07/0033|11/11/2026|640');
ok('one number written two ways, at one amount, is worth a look', !ways.found && ways.r.queries.length === 1 && ways.r.queries[0].invoice === 'AB-07-31' && /AB\/07\/0031/.test(ways.r.queries[0].why), JSON.stringify(ways.r.queries));
ok('at another amount it is not', !run('Supplier|Bill No|Bill Date|Amount\nHeronsgate Haulage|AB/07/0031|03/11/2026|500\nHeronsgate Haulage|AB-07-31|09/11/2026|900').asked);

// ---- quantity times rate ----
const trips = (last: string) => run(`Supplier|Bill No|Bill Date|Trips|Rate|Amount\nHeronsgate Haulage|T1|03/11/2026|2|250|500\nHeronsgate Haulage|T2|04/11/2026|3|250|750\nHeronsgate Haulage|T3|05/11/2026|4|250|${last}`);
ok('four trips at 250 shown as 1,250 are 250 over', trips('1250').found === 'T3 arithmetic 250', `${trips('1250').found} / ${trips('1250').asked}`);
ok('and right as 1,000, or with a usual tax in it', !trips('1000').found && !trips('1180').found, trips('1180').found);
ok('where the two columns never give the amount, they are not what we think, and nothing is claimed', !run('Supplier|Bill No|Bill Date|Trips|Rate|Amount\nHeronsgate Haulage|T1|03/11/2026|2|250|5000\nHeronsgate Haulage|T2|04/11/2026|3|250|9100').found);

// ---- the tax a row names, and the tax it charges ----
const says = (pct: string, tax: string) => run(`Supplier|Bill No|Bill Date|Taxable Value|GST %|GST Amount|Invoice Value\nHeronsgate Haulage|S1|03/11/2026|1000|${pct}|${tax}|${1000 + Number(tax)}\nHeronsgate Haulage|S2|04/11/2026|2000|18|360|2360`);
ok('a row that says 5% and charges 18% is worth a look', !says('5', '180').found && says('5', '180').asked === 'S1 gst 130', `${says('5', '180').found} / ${says('5', '180').asked}`);
ok('one that charges what it says is not', !says('5', '50').asked && !says('18', '180').asked && !says('18%', '180').asked, says('18%', '180').asked);

// ---- a credit note entered as a plus ----
const credit = run('Supplier|Voucher Type|Bill No|Bill Date|Amount|Remarks\nHeronsgate Haulage|Purchase|C1|03/11/2026|900|Freight\nHeronsgate Haulage|Credit Note|CN-4|05/11/2026|200|Short delivery\nHeronsgate Haulage|Purchase|C2|06/11/2026|700|Freight');
ok('a credit note entered as a plus is taken off, and asked about', credit.r.billedInr === 1400 && credit.r.queries.some((q) => q.kind === 'credit' && q.invoice === 'CN-4' && q.amount === 0 && /₹200/.test(q.why)) && !credit.found, JSON.stringify([credit.r.billedInr, credit.r.queries]));
ok('one entered as a minus is left as it is', run('Supplier|Voucher Type|Bill No|Bill Date|Amount\nHeronsgate Haulage|Purchase|C1|03/11/2026|900\nHeronsgate Haulage|Credit Note|CN-4|05/11/2026|-200\nHeronsgate Haulage|Purchase|C2|06/11/2026|700').asked === '');

// ---- a currency column by any name ----
for (const head of ['Curr.', 'Crcy', 'Currency Type', 'FC']) {
  const x = run(`Supplier|Bill No|Bill Date|Amount|${head}\nHeronsgate Haulage|F1|03/11/2026|100|USD\nHeronsgate Haulage|F2|04/11/2026|900|INR`);
  ok(`dollars are not added as rupees: ${head}`, x.pack.lines.map((l) => l.ccy).join() === 'USD,INR' && x.r.billedInr > 5000, `${x.pack.lines.map((l) => l.ccy)} ${x.r.billedInr}`);
}
const aed = read('Supplier|Bill No|Bill Date|Amount|Curr\nHeronsgate Haulage|F1|03/11/2026|100|AED\nHeronsgate Haulage|F2|04/11/2026|900|INR');
ok('a currency we cannot turn into rupees is left out and named', aed.items.length === 1 && /AED/.test(aed.errors[0].msg), JSON.stringify(aed.errors));
const localAmount = read('Vendor|Document Type|Reference|Document Date|Amount in local currency|Document Currency\nHeronsgate Haulage|RE|F1|03/11/2026|8300.00|USD');
ok('an amount in local currency is in rupees, whatever the document was in', localAmount.items[0]?.ccy === 'INR', JSON.stringify(localAmount));

// ---- a minus entry is never asked money for ----
for (const [name, head, row] of [
  ['with its tax below zero', 'Taxable Value|GST|Invoice Value', '-200|-10|-210'],
  ['with the minus left off its tax', 'Taxable Value|GST|Invoice Value', '-200|10|-210'],
  ['with the minus left off its total', 'Taxable Value|GST|Invoice Value', '-200|-10|210'],
  ['with the tax only in the total', 'Taxable Value|Invoice Value', '-200|-210'],
  ['in brackets', 'Taxable Value|GST|Invoice Value', '(200)|(10)|(210)'],
  ['with an odd tax', 'Taxable Value|GST|Invoice Value', '-200|-61|-261'],
] as const) {
  const plus = head.includes('GST') ? '1000|50|1050' : '1000|1050';
  const x = run(`Supplier|Bill No|Bill Date|${head}\nHeronsgate Haulage|M1|03/11/2026|${plus}\nHeronsgate Haulage|M2|04/11/2026|${row}\nHeronsgate Haulage|M3|05/11/2026|${plus}\nHeronsgate Haulage|M4|06/11/2026|${plus}`);
  ok(`a minus entry ${name} is not asked money for`, !x.found && !x.r.queries.some((q) => q.invoice === 'M2' && q.amount) && !x.r.held, `${x.found} / ${x.asked} / ${JSON.stringify(x.r.held)}`);
}

// ---- a cancellation under another reference ----
const H = 'Supplier|Bill No|Bill Date|Amount|Remarks';
const B = (no: string, date: string, amount: string, text = '') => `Heronsgate Haulage|${no}|${date}|${amount}|${text}`;
const rest = [B('K8', '20/11/2026', '410'), B('K9', '21/11/2026', '520')];
const file = (...rows: string[]) => run([H, ...rows, ...rest].join('\n'));
const k4 = file(B('K4', '03/11/2026', '300'), B('cancels entry 12', '05/11/2026', '-300'), B('K4', '06/11/2026', '300'));
ok('a cancellation under another reference leaves one bill', !k4.found && !k4.asked && k4.r.counts.invoices === 3 && k4.r.billedInr === 1230, `${k4.found} / ${k4.asked} / ${k4.r.counts.invoices}`);
ok('with one such bill the minus stays a credit beside it', file(B('K4', '03/11/2026', '300'), B('CN 1', '05/11/2026', '-300')).r.counts.invoices === 4);

// ---- the rule: a repeat is claimed only when nothing in the file argues against it ----
const look = (x: ReturnType<typeof run>, why: RegExp) => !x.r.findings.some((f) => f.kind === 'duplicate') && x.r.recoverableInr === 0 && x.r.queries.some((q) => q.kind === 'sent-twice' && q.amount === 0 && q.amountInr === 0 && why.test(q.why));
const say = (x: ReturnType<typeof run>) => `${x.found} / ${x.r.queries.map((q) => `${q.kind} ${q.amount} ${q.why}`).join(' | ')}`;
const sure = file(B('K4', '03/11/2026', '300'), B('K4', '06/11/2026', '300'));
ok('with nothing against it, a repeat is claimed', sure.found === 'K4 duplicate 300', say(sure));
const about = file(B('K4', '03/11/2026', '300'), B('K4', '06/11/2026', '300'), B('CR 7', '09/11/2026', '-295'));
ok('a minus of about that size from the carrier', look(about, /minus entry of about this amount \(-₹295, CR 7\)/), say(about));
ok('a minus of quite another size does not argue', file(B('K4', '03/11/2026', '300'), B('K4', '06/11/2026', '300'), B('CR 7', '09/11/2026', '-40')).found === 'K4 duplicate 300');
ok('nor does another carrier’s', file(B('K4', '03/11/2026', '300'), B('K4', '06/11/2026', '300'), 'Otterbourne Lines|CR 7|09/11/2026|-300|').found === 'K4 duplicate 300');
const undated = file(B('K4', '03/11/2026', '300'), B('K4', '', '-300'), B('K4', '06/11/2026', '300'));
ok('a row of that number that could not be read', look(undated, /row 3 of the file belongs with it and could not be read/), say(undated));
const undated2 = file(B('K4', '03/11/2026', '300'), B('Z1', '', '-300'), B('K4', '06/11/2026', '300'));
ok('an unread minus of that amount under another number', look(undated2, /row 3 of the file/), say(undated2));
const garbled = file(B('K4', '03/11/2026', '300'), B('K4', '05/11/2026', 'see note'), B('K4', '06/11/2026', '300'));
ok('a row of that number with an amount nobody can read', look(garbled, /row 3 of the file/), say(garbled));
for (const words of ['Cancelled and sent again', 'Revised bill', 'Part payment 2', 'Corrected copy', 'Reversal pending']) { const x = file(B('K4', '03/11/2026', '300'), B('K4', '06/11/2026', '300', words)); ok(`a row that says “${words}”`, look(x, /row 3 says/), say(x)); }
const second = file(B('K4', '03/11/2026', '300'), B('K4', '06/11/2026', '180'));
ok('the same number at another amount', look(second, /the amount is not \(₹300 before\)/), say(second));
const years = file(B('K4', '20/03/2026', '300'), B('K4', '06/11/2026', '300'));
ok('the same number in another financial year', look(years, /different financial years/), say(years));
const running = run(`Supplier|Bill No|Bill Date|Charged|Balance Amount\n${[[100, 100], [0, 100], [250, 350], [40, 390], [60, 450]].map(([c, b], i) => `Heronsgate Haulage|${i === 1 ? 'R0' : `R${i}`}|0${i + 3}/11/2026|${c}|${b}`).join('\n')}`);
ok('an amount that runs on like a balance', !running.r.findings.length && running.r.recoverableInr === 0, say(running));
const other = run('Supplier|Bill No|Bill Date|LR No|From|To|Particulars|Amount\nHeronsgate Haulage|L1|03/11/2026|LR501|Hubli|Belgaum|Freight|7777\nHeronsgate Haulage|L2|05/11/2026|LR501|Hubli|Belgaum|Freight|7777\nHeronsgate Haulage|CR 1|06/11/2026|LR900|Hubli|Belgaum|Freight|-7700');
ok('the rule holds for a bill sent under another number', look(other, /minus entry of about this amount/), say(other));
const inside = run('Supplier|Bill No|Bill Date|LR No|From|To|Particulars|Amount\nHeronsgate Haulage|L1|03/11/2026|LR501|Hubli|Belgaum|Freight|7777\nHeronsgate Haulage|L1|03/11/2026|LR501|Hubli|Belgaum|Loading|100\nHeronsgate Haulage|L1|03/11/2026|LR501|Hubli|Belgaum|Loading|100\nHeronsgate Haulage|CR 1|06/11/2026|LR900|Hubli|Belgaum|Loading|-98');
ok('and for one line that repeats', look(inside, /minus entry of about this amount/), say(inside));

// ---- two amounts, one in rupees ----
const both = (head: string) => `Supplier|Bill No|Bill Date|${head}\nHeronsgate Haulage|X1|03/11/2026|USD|10|80|800\nHeronsgate Haulage|X2|04/11/2026|INR|500|1|500\nHeronsgate Haulage|X3|05/11/2026|USD|20|80|1600`;
for (const head of ['Currency|FC Amount|Ex Rate|Amount', 'Curr|Amount|Rate|INR Value', 'Ccy|Doc Amount|Exchange Rate|Value', 'Currency|Foreign Value|ROE|Rupee Value']) {
  const x = run(both(head));
  ok(`the rupee amount is used as rupees: ${head}`, x.pack.lines.map((l) => `${l.ccy} ${l.amount}`).join() === 'INR 800,INR 500,INR 1600' && !x.found, JSON.stringify([x.pack.lines.map((l) => `${l.ccy} ${l.amount}`), x.pack.errors.invoices, x.found]));
}
const byHand = t(both('Money of Bill|FC Amount|Ex Rate|Amount')), picked = readProspectInvoices(byHand, { ...prospectColumns(byHand, 'invoices').map, currency: 'Money of Bill' });
ok('and when a person picks the currency column', picked.items.map((l) => `${l.ccy} ${l.amount}`).join() === 'INR 800,INR 500,INR 1600', JSON.stringify(picked));
const unclear = run('Supplier|Bill No|Bill Date|Currency|Amount|Other Amount\nHeronsgate Haulage|X1|03/11/2026|USD|10|800\nHeronsgate Haulage|X1|04/11/2026|USD|10|790\nHeronsgate Haulage|X3|05/11/2026|USD|20|1600');
ok('where it is not clear which amount is which, a repeat is only worth a look', look(unclear, /more than one currency/), say(unclear));
ok('a dollar column alone is still dollars', run('Supplier|Bill No|Bill Date|Currency|Amount\nHeronsgate Haulage|X1|03/11/2026|USD|10').pack.lines[0].ccy === 'USD');

// ---- what a file looks like is advice: the person has the last word ----
const asBills = (text: string, change: Record<string, string> = {}) => { const rows = t(text), map = { ...prospectColumns(rows, 'invoices').map, ...change }; return { advice: readProspectInvoices(rows, map), said: readProspectInvoices(rows, map, { bills: true }) }; };
const budget = asBills('Budget 2026\nSupplier|Bill No|Bill Date|Amount\nHeronsgate Haulage|E1|03/11/2026|500');
ok('a list of bills titled Budget 2026 is read when the person says it is one', !budget.advice.items.length && budget.advice.notBills?.looksLike === 'an estimate or a quotation' && budget.said.items.length === 1 && !budget.said.notBills && !budget.said.errors.length, JSON.stringify(budget.said.errors));
const ledgerText = 'Ledger account\nDate|Particulars|Entry|Debit|Credit|Balance\n03/11/2026|Heronsgate Haulage|V/8|0|500|500\n05/11/2026|Heronsgate Haulage|V/9|0|700|1200';
const ledger = asBills(ledgerText, { carrier: 'Particulars', invoice: 'Entry', date: 'Date', amount: 'Credit' });
ok('so is a ledger, with the columns they chose', ledger.said.items.map((x) => `${x.carrier} ${x.invoice} ${x.amount}`).join() === 'Heronsgate Haulage V/8 500,Heronsgate Haulage V/9 700', JSON.stringify(ledger.said));
ok('choosing every column needed says as much', ledger.advice.items.length === 2, JSON.stringify(ledger.advice));
const statement = asBills('Statement of account\nParty|Ref|Date|Outstanding\nHeronsgate Haulage|S/1|03/11/2026|500', { invoice: 'Ref', amount: 'Outstanding' });
ok('so is a statement', statement.said.items.length === 1 && statement.said.items[0].amount === 500, JSON.stringify(statement.said));
const short = asBills('Budget 2026\nSupplier|Bill Date|Amount\nHeronsgate Haulage|03/11/2026|500');
ok('a column still missing is asked for by name', !short.said.items.length && /^Missing columns: Invoice number$/.test(short.said.errors[0].msg), JSON.stringify(short.said.errors));
const doubt = { ...guessProspect({ invoices: t(ledgerText), rates: RATES }, false), lines: readProspectInvoices(t(ledgerText.replace('V/9|0|700|1200', 'V/8|0|500|1000')), { carrier: 'Particulars', invoice: 'Entry', date: 'Date', amount: 'Balance' }, { bills: true }).items };
ok('and a repeat read from a balance is still no claim', auditProspect(doubt, Date.UTC(2026, 11, 28)).recoverableInr === 0);

// ---- a number in doubt is in doubt as a whole ----
const V = (rows: [string, string, string?][]) => file(...rows.map(([no, amount, text], i) => B(no, `0${i + 1}/11/2026`, amount, text ?? '')));
for (const words of ['VOID', 'Cancellation of bill 7', 'Reversal', 'Entry cancelled']) {
  const x = V([['B/7', '100'], ['B/7', '100', words], ['B/7', '100']]);
  ok(`an entry that says “${words}” takes one bill off though it is a plus`, !x.found && !x.asked && x.r.billedInr === 1030 && x.r.counts.invoices === 3, say(x));
}
const other7 = V([['B/7', '100'], ['V/1', '100', 'VOID'], ['B/7', '100']]);
ok('under another number too', !other7.found && other7.r.billedInr === 1030, say(other7));
const typed = run('Supplier|Bill No|Bill Date|Document Type|Amount\nHeronsgate Haulage|B/7|01/11/2026|Invoice|100\nHeronsgate Haulage|B/7|02/11/2026|Cancelled|100\nHeronsgate Haulage|B/7|03/11/2026|Invoice|100\nHeronsgate Haulage|B/8|04/11/2026|Invoice|250');
ok('or by its document type', !typed.found && typed.r.billedInr === 350, say(typed));
const four = V([['B/7', '100'], ['B/7', '100', 'Revised bill'], ['B/7', '100'], ['B/7', '100']]);
ok('one row in doubt, and none of the four is claimed', !four.found && four.r.recoverableInr === 0 && four.r.queries.some((q) => q.kind === 'sent-twice'), say(four));
const twoWays = V([['B/007', '100'], ['B-7', '100', 'Revised bill'], ['B/007', '100']]);
ok('the number written another way is the same number', !twoWays.found, say(twoWays));
ok('two real repeats beside two cancellations are claimed', V([['B/7', '100'], ['B/7', '-100'], ['B/7', '100'], ['B/7', '100'], ['C/9', '330'], ['C/9', '330', 'VOID'], ['C/9', '330'], ['C/9', '330']]).r.recoverableInr === 430);

// ---- only what was tested is named, with the number of bills ----
const some = run('Supplier|Bill No|Bill Date|Taxable Value|IGST|Invoice Value\nHeronsgate Haulage|T1|01/11/2026|500|90|590\nHeronsgate Haulage|T2|02/11/2026|700||700\nHeronsgate Haulage|T3|03/11/2026|800|144|944');
ok('tax on two of three bills is said of two', some.r.tested?.tax === 2 && some.r.tested?.totals === 3 && /these 3 bills, check the tax on 2 and add up the total on all of them\./.test(some.r.cannotSay ?? ''), some.r.cannotSay);
const noTotals = run('Supplier|Bill No|Bill Date|Amount|Invoice Value\nHeronsgate Haulage|T1|01/11/2026|500|590\nHeronsgate Haulage|T2|02/11/2026|700|826');
ok('totals that hold a tax the file never shows were not tested', noTotals.r.tested?.totals === 0 && noTotals.r.tested?.tax === 0 && !/tax|total/.test(noTotals.r.cannotSay ?? 'tax'), noTotals.r.cannotSay);

// ---- a list that leaves some charges out is no list of wrong totals ----
const partial = run(`Supplier|Bill No|Bill Date|Freight|Fuel|Total\n${Array.from({ length: 40 }, (_, i) => `Heronsgate Haulage|P${i}|03/11/2026|1000|100|${1100 + (i % 6 ? 0 : 60 + i)}`).join('\n')}`);
ok('totals above the lines on seven of forty bills are asked about', !partial.found && partial.r.recoverableInr === 0 && partial.r.queries.some((q) => q.kind === 'odd' && /charges that the file doesn’t show/.test(q.why)), say(partial));
done();
