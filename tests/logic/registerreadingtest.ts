// The invoice check on registers as companies keep them (#2142): whose number is read, sums by weight, tax named in a heading, credit
// notes, foreign amounts, and questions that say which bills they are about. Every file here is made up.
import { auditProspect, guessProspect, prospectColumns, readProspectInvoices, reportSheets } from '../../src/kernel/prospect';
import { done, ok } from './_ok';

const t = (s: string) => s.trim().split('\n').map((l) => l.split('|').map((c) => c.trim()));
const S = 'Heronsgate Haulage', O = 'Larkspur Roadlines';
const day = (i: number) => `${String((i % 28) + 1).padStart(2, '0')}/11/2026`;
const rows = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i)).join('\n');
/** The file read as the page reads it: the columns found, or those a visitor picks instead. */
const run = (text: string, pick: Record<string, string> = {}) => {
  const file = t(text);
  const read = readProspectInvoices(file, { ...prospectColumns(file, 'invoices').map, ...pick });
  const r = auditProspect({ lines: read.items, rates: [], legs: [], simulated: false, files: [] }, Date.UTC(2027, 0, 1));
  return { read, r, found: r.findings.map((f) => `${f.invoice} ${f.kind} ${f.recoverable} ${f.ccy}`).join('; '), asked: r.queries.map((q) => `${q.invoice} ${q.kind} ${q.amount}`).join('; ') };
};
const say = (x: ReturnType<typeof run>) => JSON.stringify([x.found, x.asked, x.r.queries.map((q) => q.why), x.r.cannotSay, x.read.readAs?.billNumber, x.read.errors.slice(0, 2)]);

// ---- whose number ----
const two = (ours: string, theirs: string, date = 'Bill Date') => run(`${ours}|Supplier|${theirs}|${date}|Amount\n${rows(6, (i) => `E${i}|${S}|${i === 5 ? 'H2' : `H${i}`}|${day(i)}|${i === 5 ? 1200 : 1000 + i * 100}`)}`);
for (const [ours, theirs] of [['Voucher No', 'Bill No'], ['Invoice No', 'Vendor Bill Ref'], ['Doc No', 'Transporter Inv No'], ['Document Number', 'Supplier Invoice No'], ['Entry No', 'Invoice Number'], ['Voucher No', 'Party Ref No']]) {
  const x = two(ours, theirs);
  ok(`“${theirs}” is read and not “${ours}”, and the repeat shows`, x.read.readAs?.billNumber === theirs && x.found === 'H2 duplicate 1200 INR' && !x.read.readAs?.entryNumber, say(x));
}
for (const other of ['Vendor No', 'Vendor Code', 'E-way Bill No', 'Airway Bill No', 'Carrier Ref', 'Supplier Invoice Date']) {
  const x = run(`Bill No|Supplier|${other}|Date|Amount\n${rows(6, (i) => `E${i}|${S}|${other.endsWith('Date') ? day(i) : '10045'}|${day(i)}|1000`)}`);
  ok(`“${other}” is not the bill number`, x.read.readAs?.billNumber === 'Bill No' && !x.found, say(x));
}
const gaps = run(`Invoice No|Supplier|Party Bill No|Invoice Date|Amount\n${rows(6, (i) => `E${i}|${S}|${i === 3 ? '' : `H${i}`}|${day(i)}|${1000 + i * 100}`)}`);
ok('a row with none of the carrier’s numbers is still a bill, under ours', gaps.r.counts.invoices === 6 && !gaps.read.errors.length && gaps.read.items[3].invoice === 'E3', say(gaps));
const entry = run(`Voucher No|Supplier|Date|Amount\n${rows(6, (i) => `V${i}|${S}|${day(i)}|${1000 + i * 100}`)}`);
ok('with our own number alone, no word that repeats were looked for', entry.r.tested?.repeats === false && /^“Voucher No” looks like your own entry number.*can’t show/.test(entry.r.cannotSay ?? '') && !/look for repeats in/.test(entry.r.cannotSay ?? '') && entry.r.coverage.some((c) => /Voucher No/.test(c)), say(entry));
const counted = run(`Invoice No|Supplier|Invoice Date|Amount\n${rows(6, (i) => `INV-10${i}|${i % 2 ? S : O}|${day(i)}|${1000 + i * 100}`)}`);
ok('one run of numbers over two carriers is ours too, whatever its heading', counted.r.tested?.repeats === false, say(counted));
ok('a carrier’s own number is none of that', two('Voucher No', 'Bill No').r.tested?.repeats === true);

// ---- weight times rate ----
const kg = run(`Supplier|Bill No|Bill Date|Weight Kg|Rate per Kg|Amount\n${rows(8, (i) => `${S}|W${i}|${day(i)}|${500 + i * 50}|8|${(500 + i * 50) * 8 + (i === 6 ? 900 : 0)}`)}`);
ok('an amount above weight times rate is found', kg.found === 'W6 arithmetic 900 INR' && /800 kg × ₹8 is ₹6,400; the line says ₹7,300/.test(kg.r.findings[0].evidence), say(kg));
const mt = run(`Supplier|Bill No|Bill Date|Weight MT|Rate PMT|Freight|Total\n${rows(8, (i) => `${S}|W${i}|${day(i)}|${5 + i}|1200|${(5 + i) * 1200}|${(5 + i) * 1200}`)}`);
ok('by the tonne, and said so when nothing is wrong', !mt.found && !mt.asked && mt.r.tested?.weights === 8 && /check weight times rate on all of them/.test(mt.r.cannotSay ?? ''), say(mt));
const light = (amounts: [number, number]) => run(`Supplier|Bill No|Bill Date|Weight|Rate|Amount\n${rows(12, (i) => `${S}|W${i}|${day(i)}|${i < 2 ? 20 + i : 500 + i * 50}|8|${i < 2 ? amounts[i] : (500 + i * 50) * 8}`)}`);
ok('one amount on two light loads is a minimum charge', !light([500, 500]).found && !light([500, 500]).asked, say(light([500, 500])));
ok('a light load above its sum is asked about, not claimed', !light([500, 168]).found && light([500, 168]).asked === 'W0 own-sum 340', say(light([500, 168])));
const loose = run(`Supplier|Bill No|Bill Date|Weight|Rate|Amount\n${rows(8, (i) => `${S}|W${i}|${day(i)}|${500 + i * 50}|8|${3000 + i * 777}`)}`);
ok('weight and rate that don’t give the amounts are not held against them', !loose.found && !loose.asked && loose.r.tested?.weights === 0, say(loose));

// ---- a tax rate in the heading ----
const headed = (h: string, tax: (i: number) => number, halves = 1) => run(`Supplier|Bill No|Bill Date|Freight|${h}|Total\n${rows(6, (i) => `${S}|W${i}|${day(i)}|${9000 * (i + 1)}|${Array(halves).fill(tax(i) / halves).join('|')}|${9000 * (i + 1) + tax(i)}`)}`);
const five = (i: number) => 450 * (i + 1);
ok('18% under “GST 5%” is asked about', headed('GST 5%', (i) => (i === 4 ? 8100 : five(i))).asked === 'W4 gst 5850' && /heading names a tax rate of 5%/.test(headed('GST 5%', (i) => (i === 4 ? 8100 : five(i))).r.queries[0].why));
ok('and under its two halves', headed('CGST @ 2.5%|SGST @ 2.5%', (i) => (i === 4 ? 8100 : five(i)), 2).asked === 'W4 gst 5850');
ok('the rate it names is right', !headed('GST 5%', five).asked && !headed('CGST 2.5%|SGST 2.5%', five, 2).asked);

// ---- a credit note entered as a plus ----
const credit = (column: string, cell: (i: number) => string, no = (i: number) => `H${i}`) => run(`Supplier|Bill No|Bill Date|${column}|Amount\n${rows(6, (i) => `${S}|${no(i)}|${day(i)}|${cell(i)}|${1000 + i * 111}`)}`);
for (const [column, credited, other] of [['Type', 'Credit Note', 'Invoice'], ['Doc Type', 'CN', 'INV'], ['Voucher Type', 'Credit', 'Purchase'], ['Bill Category', 'Cr Note', 'Bill'], ['Narration', 'Being credit note received for shortage', 'Freight'], ['Remarks', 'Credit note no. 45 due to short delivery', ''], ['Comments', 'credit memo 12', 'ok']]) {
  const x = credit(column, (i) => (i === 3 ? credited : other));
  ok(`“${credited}” under “${column}” is a credit`, x.asked === 'H3 credit 0' && x.r.billedInr === 6000 + 15 * 111 - 2 * 1333, say(x));
}
for (const text of ['Credit note awaited', 'Freight less credit note 12', 'No credit note', 'Paid after credit note adjusted'])
  ok(`“${text}” is no credit note`, !credit('Remarks', (i) => (i === 3 ? text : '')).asked, say(credit('Remarks', (i) => (i === 3 ? text : ''))));
ok('“Cr” on every row is the side of the ledger', !credit('Entry Type', () => 'Cr').asked && credit('Entry Type', () => 'Cr').r.counts.invoices === 6);
const numbered = credit('Remarks', () => '', (i) => (i === 3 ? 'CN-77' : `INV-${i}`));
ok('a number like a credit note’s is asked about, and still counts as a bill', numbered.asked === 'CN-77 credit 0' && numbered.r.counts.invoices === 6 && /starts with “CN”/.test(numbered.r.queries[0].why), say(numbered));
ok('a carrier whose numbers all start CN has consignment notes', !credit('Remarks', () => '', (i) => `CN${i}`).asked);
const same = run(`Supplier|Bill No|Bill Date|Document Type|Amount\n${S}|H1|01/11/2026|Invoice|500\n${S}|H1|05/11/2026|Credit Note|500\n${S}|H2|01/11/2026|Invoice|700`);
ok('it is said even when it takes its own bill away', same.asked === 'H1 credit 0' && !same.found && same.r.billedInr === 700, say(same));

// ---- the row's own sums ----
const fx = (wrong: number) => `Supplier|Bill No|Bill Date|Currency|FC Amount|Ex Rate|INR Amount\n${rows(6, (i) => `${S}|${i === 5 ? 'H2' : `H${i}`}|${day(i)}|EUR|${i === 5 || i === 2 ? 2060 : 1000 + i * 10}|90|${(i === 5 || i === 2 ? 2060 : 1000 + i * 10) * 90 + (i === 4 ? wrong : 0)}`)}`;
const off = run(fx(1900));
ok('rupees that are not the foreign amount at its rate are asked about', off.asked === 'H4 own-sum 1900' && /EUR 1,040 at 90 is ₹93,600; the row says ₹95,500/.test(off.r.queries[0].why) && off.found === 'H2 duplicate 185400 INR', say(off));
ok('and rupees that are, are not', !run(fx(0)).asked);
const picked = run(fx(0), { amount: 'FC Amount' });
ok('the foreign column chosen by hand is in its own currency', picked.found === 'H2 duplicate 2060 EUR' && picked.r.recoverableInr > 2060 * 50, say(picked));
const named = run(`Supplier|Bill No|Bill Date|Currency|Invoice Value (FC)|Invoice Value (INR)\n${S}|A1|02/11/2026|EUR|2060|185400\n${S}|A1|04/11/2026|EUR|2060|185400\n${S}|A2|04/11/2026|INR|500|500`, { amount: 'Invoice Value (FC)' });
ok('also where no rate is given, and a rupee row stays in rupees', named.found === 'A1 duplicate 2060 EUR' && named.read.items[2].ccy === 'INR', say(named));
const perCharge = run(`Supplier|Bill No|Bill Date|Particulars|Currency|FC Amount|Ex Rate|Amount INR\n${rows(4, (i) => `${S}|H${i}|${day(i)}|Ocean freight|USD|${100 + i}|84|${(100 + i) * 84}\n${S}|H${i}|${day(i)}|Documentation|USD|${100 + i}|84|${(100 + i) * 84}`)}`, { amount: 'FC Amount' });
ok('a foreign amount that is the same on each charge is named as that', /the bill’s amount in another currency/.test(perCharge.read.refused?.why ?? ''), say(perCharge));
const inside = run(`Supplier|Bill No|Bill Date|Taxable Value|Invoice Value\n${rows(8, (i) => `${S}|H${i}|${day(i)}|${1000 + i * 100}|${Math.round((1000 + i * 100) * 118 + (i === 4 ? 35000 : 0)) / 100}`)}`);
ok('a total out of step with the others, where the tax is inside it', !inside.found && inside.asked === 'H4 total 350', say(inside));
const reverse = (taxed: (i: number) => boolean, total: boolean) => run(`Supplier|Bill No|Bill Date|Reverse Charge|Amount|GST|Total\n${rows(6, (i) => `${S}|H${i}|${day(i)}|${i < 4 ? 'Yes' : 'No'}|${1000 + i * 100}|${taxed(i) ? 50 + i * 5 : 0}|${1000 + i * 100 + (total && taxed(i) ? 50 + i * 5 : 0)}`)}`);
ok('tax charged on a bill under reverse charge is asked about', reverse((i) => i > 2, true).asked === 'H3 gst 65', say(reverse((i) => i > 2, true)));
ok('tax the books keep beside such bills, and not in their total, is not', !reverse(() => true, false).asked, say(reverse(() => true, false)));

// ---- two columns of tax under one heading ----
for (const [name, second] of [['no heading', ''], ['the same heading', 'GST']]) {
  const x = run(`Supplier|Bill No|Bill Date|Taxable Amount|GST|${second}|Invoice Value\n${rows(6, (i) => `${S}|H${i}|${day(i)}|${1000 + i * 100}|${90 + i * 9}|${90 + i * 9}|${1180 + i * 118 + (i === 5 ? 400 : 0)}`)}`);
  ok(`the second tax column with ${name} is read`, x.read.items.filter((l) => l.code === 'TAX').length === 12 && x.found === 'H5 arithmetic 400 INR', say(x));
}

// ---- questions about many bills say which ----
const tax7 = run(`Supplier|Bill No|Bill Date|Amount|GST\n${rows(8, (i) => `${S}|H${i}|${day(i)}|${10000 + i * 1000}|${700 + i * 70}`)}`);
ok('one doubt about the tax on most bills is one question about the column', tax7.r.queries.length === 1 && tax7.r.queries[0].kind === 'odd' && tax7.r.queries[0].amount === 0 && /second tax column.* The bills: H0, H1,/.test(tax7.r.queries[0].why), say(tax7));
const partial = run(`Supplier|Bill No|Bill Date|Freight|Fuel|Total\n${rows(60, (i) => `${S}|P${i}|${day(i)}|${1000 + i}|100|${1100 + i + (i % 5 ? 0 : 60 + i)}`)}`);
const odd = partial.r.queries.find((q) => q.kind === 'odd');
ok('the bills with odd totals are listed, ten of them in the sentence and all in the field', !partial.found && odd?.bills?.length === 11 && /The bills: P0, P5, .* and 1 more\.$/.test(odd.why) && !/₹/.test(odd.why), JSON.stringify(odd));
ok('and all of them in the workbook', reportSheets(partial.r, 'x').some((s) => s.rows.some((x) => /P55\.$/.test(String(x.why ?? '')))));
ok('the sample of a file read from guessed columns is the same', guessProspect({ invoices: t(fx(0)), rates: t('Supplier|From|To|Rate\nX|A|B|7') }, false).lines.length === 6);

// ---- an ERP's list of documents: its own number, the carrier's under Reference, and a vendor code called "Inv. Vendor" ----
const erp = (heads: string, ref = true) => `Doc. No.|${heads}|Vendor Name|Year|${ref ? 'Reference|' : ''}Doc. Date|Posting Date|Net Amount|IGST|Gross Amount\n${rows(21, (i) => {
  const net = 20000 + i * 750, tax = net * 0.18, who = i % 2 ? [S, '300412'] : [O, '300517'];
  const no = `${i % 2 ? 'HH' : 'LR'}/${i < 2 ? `014/26-27-${i}` : 200 + i}`;
  return `51000${100 + i}|${who[1]}|${who[0]}|2026|${ref ? `${no}|` : ''}${day(i)}|${day(i + 1)}|${net}|${tax}|${net + tax + (i === 9 ? 4500 : 0)}`;
})}`;
for (const code of ['Inv. Vendor', 'Inv. Party', 'Invoice Supplier', 'Vendor']) {
  const x = run(erp(code));
  ok(`“${code}” is a code and not the bill number: 21 bills, and the wrong total is found`, x.read.readAs?.billNumber === 'Reference' && x.r.counts.invoices === 21 && x.found === 'HH/209 arithmetic 4500 INR' && !x.asked, say(x));
  const y = run(erp(code, false));
  ok('and with no reference the document number is read', y.read.readAs?.billNumber === 'Doc. No.' && y.r.counts.invoices === 21 && y.found === '51000109 arithmetic 4500 INR' && y.r.tested?.repeats === false, say(y));
}
for (const column of ['Year', 'Doc. No.']) for (const key of ['amount', 'total']) ok(`“${column}” as the ${key} claims no repeat there`, !/duplicate/.test(run(erp('Inv. Party'), { [key]: column }).found), say(run(erp('Inv. Party'), { [key]: column })));
const perLine = run(`Bill No|Supplier|Bill Date|Particulars|Amount\n${rows(12, (i) => `H${i >> 2}|${S}|${day(i >> 2)}|${['Freight', 'Loading charges', 'Halting charges', 'Toll'][i % 4]}|${1000 + i * 10}`)}`);
ok('a number that stands on each charge of its bill is the bill number', perLine.read.readAs?.billNumber === 'Bill No' && perLine.r.counts.invoices === 3, say(perLine));

// ---- one number written two ways, with the tax inside the total ----
const ways = run(`Supplier|Bill No|Bill Date|Taxable Value|Invoice Value\n${rows(9, (i) => `${S}|${i === 2 ? 'AB-014/26-27' : i === 7 ? 'AB 14 2627' : `AB-${30 + i}/26-27`}|${day(i)}|${i === 7 ? 1200 : 1000 + i * 100}|${(i === 7 ? 1200 : 1000 + i * 100) * 1.18}`)}`);
ok('the same number in other groups of digits is asked about', !ways.found && ways.asked === 'AB 14 2627 two-ways 1200', say(ways));

// ---- weight and price under two rows of headings ----
const twoRows = run(`|||Weight (MT)||Rate|Amount|\nSupplier|Bill No|Bill Date|Actual|Charged|Rs. / tonne|Freight|Total\n${rows(10, (i) => `${S}|T${i}|${day(i)}|${8 + i}|${9 + i}|1100|${(9 + i) * 1100 + (i === 6 ? 2200 : 0)}|${(9 + i) * 1100 + (i === 6 ? 2200 : 0)}`)}`);
ok('weight times rate is tested there', twoRows.r.tested?.weights === 10 && twoRows.found === 'T6 arithmetic 2200 INR', say(twoRows));

// ---- a broker's list: duty and port dues passed on, GST on the agency part only ----
const broker = (wrong: number) => run(`Broker|Bill No|Bill Date|Agency Charges|Customs Duty|CFS and port dues paid|GST|Bill Total\n${rows(10, (i) => {
  const a = 3500 + i * 100, duty = 41000 + i * 1300, port = 6200 + (i % 4) * 90;
  return `${S}|CB${i}|${day(i)}|${a}|${duty}|${port}|${a * 0.18}|${a * 1.18 + duty + port + (i === 4 ? wrong : 0)}`;
})}`.replace('Broker|', 'Supplier|'));
ok('a broker’s list that is right is not held, claimed or asked about', !broker(0).r.held && !broker(0).found && !broker(0).asked && broker(0).r.tested?.totals === 10, say(broker(0)));
ok('and a wrong total in it is found', broker(900).found === 'CB4 arithmetic 900 INR', say(broker(900)));

// ---- the workbook's summary counts what its sheet lists, and a number is named once ----
const both = run(`Supplier|Bill No|Bill Date|Type|Freight|GST 5%|Total\n${rows(8, (i) => { const net = 9000 * (i + 1), tax = net * (i === 4 ? 0.18 : 0.05); return `${S}|H${i}|${day(i)}|${i === 2 ? 'Credit Note' : 'Invoice'}|${net}|${tax}|${net + tax}`; })}`);
const sheets = reportSheets(both.r, 'x');
const line = sheets[0].rows.find((x) => /^Worth asking about/.test(String(x.item)));
const sheet = sheets.find((x) => x.title === 'Worth asking about')!;
ok('the summary counts the lines of its sheet, with no amount: a whole bill and a small difference don’t add up to anything', both.r.queries.length === 2 && line?.n === sheet.rows.length && line != null && !('inr' in line), JSON.stringify([line, sheet.rows]));
const often = run(`Supplier|Bill No|Bill Date|Amount\n${rows(20, (i) => `${S}|${i < 12 ? `H${i % 3}` : `K${i}`}|${day(i)}|${i < 12 ? 1000 + (i % 3) : 2000 + i}`)}`);
const asked = often.r.queries.find((q) => q.kind === 'odd');
ok('a number that is on many of the bills is named once', asked?.bills?.join() === 'H0,H1,H2' && /The bills: H0, H1, H2\.$/.test(asked.why), JSON.stringify(often.r.queries));
done();
