// A column chosen that is something else (#2142): amounts as the bill number, money as the date, a tax as the amount. The check says so
// and claims nothing from it. And a ledger's own entries, which take no bill back. Every file here is made up.
import { auditProspect, prospectColumns, readProspectInvoices } from '../../src/kernel/prospect';
import { done, ok } from './_ok';

const t = (s: string) => s.trim().split('\n').map((l) => l.split('|').map((c) => c.trim()));
const S = 'Heronsgate Haulage', O = 'Larkspur Roadlines';
const day = (i: number) => `${String((i % 28) + 1).padStart(2, '0')}/11/2026`;
const rows = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i)).join('\n');
const run = (text: string, pick: Record<string, string> = {}) => {
  const file = t(text);
  const read = readProspectInvoices(file, { ...prospectColumns(file, 'invoices').map, ...pick });
  const r = auditProspect({ lines: read.items, rates: [], legs: [], simulated: false, files: [] }, Date.UTC(2027, 0, 1));
  return { read, r, found: r.findings.map((f) => `${f.invoice} ${f.kind} ${f.recoverable} ${f.ccy}`).join('; '), asked: r.queries.map((q) => `${q.invoice} ${q.kind} ${q.amount}`).join('; ') };
};
const say = (x: ReturnType<typeof run>) => JSON.stringify([x.found, x.asked, x.r.held, x.r.queries.map((q) => q.why), x.r.cannotSay, x.read.refused, x.read.errors.slice(0, 2)]);

// two lorry bills of one amount on most days, as any register has
const reg = `Supplier|Bill No|Bill Date|Freight|Halting|Loading|GST|Total|Rate Unit\n${rows(12, (i) => `${i % 2 ? S : O}|${i % 2 ? 'H' : 'L'}${i}|${day(i)}|${18000 + 1000 * (i >> 2)}|500|${i % 3 ? 300 : 450}|${(18800 + 1000 * (i >> 2)) * 0.05}|${(18800 + 1000 * (i >> 2)) * 1.05}|per trip`)}`;

// ---- a column that is not the bill number ----
for (const [h, why] of [['Freight', /looks like amounts, not bill numbers/], ['Halting', /looks like amounts/], ['Loading', /looks like amounts/], ['GST', /looks like amounts/], ['Total', /looks like amounts/], ['Rate Unit', /holds words, not bill numbers/]] as const) {
  const x = run(reg, { invoice: h });
  ok(`“${h}” as the bill number: asked, and nothing claimed`, why.test(x.r.held?.cause ?? '') && /number of each bill\?/.test(x.r.held?.fix ?? '') && !x.found && !x.asked && !x.r.recoverableInr && x.r.tested?.repeats === false, say(x));
}
const few = run(`Supplier|Bill No|Bill Date|Lorry|Amount\n${rows(12, (i) => `${i % 2 ? S : O}|H${i}|${day(i)}|T${i % 3}|${1000 + 500 * (i % 3)}`)}`, { invoice: 'Lorry' });
ok('the same few values on many bills are no numbers of bills', /same few values/.test(few.r.held?.cause ?? '') && !few.found, say(few));
for (const [name, nos] of [['plain', (i: number) => `${4501 + i * 7}`], ['short', (i: number) => `${i + 1}`], ['round', (i: number) => `${1000 + i * 50}`]] as const) {
  const x = run(`Supplier|Our No|Number|Bill Date|Amount\n${rows(8, (i) => `${S}|E${i}|${nos(i === 7 ? 2 : i)}|${day(i)}|${i === 7 ? 1222 : 1000 + i * 111}`)}`, { invoice: 'Number' });
  ok(`${name} whole numbers can be bill numbers, and the repeat is claimed`, !x.r.held && /duplicate 1222 INR/.test(x.found), say(x));
}

// ---- a column that is not the date ----
const serial = run(`Supplier|Bill No|Bill Date|Freight|Total\n${rows(8, (i) => `${S}|H${i}|${day(i)}|${58200 + i * 1700}|${61000 + i * 1800}`)}`, { date: 'Total' });
ok('amounts that would be dates in 2067 are refused as the date', serial.read.refused?.field === 'date' && serial.read.refused.column === 'Total' && !serial.read.items.length && /holds amounts, not dates/.test(serial.read.refused.why), say(serial));
const near = run(`Supplier|Bill No|Bill Date|Freight|Total\n${rows(8, (i) => `${S}|H${i}|${day(i)}|${45200 + i * 100}|${46000 + i * 100}`)}`, { date: 'Freight' });
ok('and amounts that would be dates in 2023', near.read.refused?.field === 'date', say(near));
const later = run(`Supplier|Bill No|Bill Date|Lease End Date|Amount\n${rows(6, (i) => `${S}|H${i}|${day(i)}|01/04/${2059 + i * 6}|${1000 + i}`)}`, { date: 'Lease End Date' });
ok('dates from 2059 to 2089 are not those of bills', /gives dates in 2059 to 2089/.test(later.read.refused?.why ?? ''), say(later));
const typo = run(`Supplier|Bill No|Bill Date|Amount\n${rows(6, (i) => `${S}|H${i}|${i === 2 ? '03/11/2062' : day(i)}|${1000 + i}`)}`);
ok('one date far off is that row’s problem', !typo.read.refused && typo.read.items.length === 5 && /too far off to be a bill’s/.test(typo.read.errors[0]?.msg ?? ''), say(typo));
ok('serial numbers under a date heading are dates', run(`Supplier|Bill No|Bill Date|Amount\n${rows(4, (i) => `${S}|H${i}|${46330 + i}|${1000 + i}`)}`).read.items.length === 4);

// ---- a column that is only part of the amount ----
for (const [h, why] of [['GST', /the tax on a bill/], ['Halting', /one of the charges on a bill/]] as const) {
  const x = run(reg.replace(/H11\|/, 'H9|'), { amount: h });
  ok(`“${h}” as the amount: said, and nothing claimed`, why.test(x.r.held?.cause ?? '') && !x.found && !x.r.recoverableInr, say(x));
}
ok('the freight as the amount is a choice a person may make', !run(reg, { amount: 'Freight' }).r.held, say(run(reg, { amount: 'Freight' })));

// ---- entries of the ledger that are no bills ----
const ledger = (entry: string) => run(`Supplier|Bill No|Bill Date|Freight|GST|Total|Narration\n${S}|H1|02/11/2026|9000|450|9450|Hubli\n${entry}\n${S}|H1|09/11/2026|9000|450|9450|Hubli\n${S}|H3|10/11/2026|4000|200|4200|Hubli`);
for (const entry of [`${S}||03/11/2026|||460|TDS deducted by party`, `${S}||03/11/2026|||9100|Payment NEFT`, `${S}||03/11/2026|||-9200|Receipt H1`, `||01/11/2026|||9300|Opening balance`, `||30/11/2026|||9400|Closing balance`])
  ok(`“${entry.split('|').pop()}” puts no repeat in doubt`, ledger(entry).found === 'H1 duplicate 9450 INR', say(ledger(entry)));
for (const entry of [`${S}||03/11/2026|||9450|Payment NEFT`, `${S}||03/11/2026|||9300|Payment reversed`, `${S}||03/11/2026|||9100|`])
  ok(`“${entry.split('|').slice(-2).join(' ')}” does`, !ledger(entry).found && /sent-twice/.test(ledger(entry).asked), say(ledger(entry)));

// ---- a whole register: a rate in the heading and a weight that are each wrong on one bill ----
const register = run(`Transporter|Bill No|Bill Date|From|To|Weight Kg|Rate per Kg|Freight|Loading|GST 5%|Total\n${rows(27, (i) => {
  const kg = 9000 + i * 110, freight = kg * 4 + (i === 20 ? 8000 : 0), net = freight + 600, tax = net * (i === 11 ? 0.18 : 0.05);
  return `${i % 3 ? S : O}|R${i}|${day(i)}|Hubli|Belgaum|${kg}|4|${freight}|600|${tax.toFixed(2)}|${(net + tax).toFixed(2)}`;
})}`);
ok('18% under “GST 5%” and a weight that is ₹8,000 out are both seen in 27 bills', register.found === 'R20 arithmetic 8000 INR' && /^R11 gst \d/.test(register.asked) && register.r.queries.length === 1 && register.r.tested?.weights === 27 && register.r.tested.tax === 27, say(register));
const euros = run(`Supplier|Bill No|Bill Date|Currency|FC Amount|Ex Rate|INR Amount\n${rows(6, (i) => `${S}|${i === 5 ? 'H2' : `H${i}`}|${day(i)}|EUR|${i === 5 || i === 2 ? 2060 : 1000 + i * 10}|90|${(i === 5 || i === 2 ? 2060 : 1000 + i * 10) * 90}`)}`, { amount: 'FC Amount' });
ok('a repeat in euros is shown in euros', euros.found === 'H2 duplicate 2060 EUR' && !/₹2,060/.test(JSON.stringify(euros.r)), say(euros));

// ---- and every choice of columns over a register in which nothing is sent twice ----
const heads = prospectColumns(t(reg), 'invoices').headers;
const claims = heads.flatMap((invoice) => heads.flatMap((amount) => heads.flatMap((date) => {
  const x = run(reg, { invoice, amount, date });
  return x.found ? [`${invoice} / ${amount} / ${date}: ${x.found}`] : [];
})));
ok('no choice of number, amount and date claims anything in a register that is right', !claims.length, `${claims.length}: ${claims.slice(0, 4).join(' ; ')}`);

// ---- the warning stands whatever else is changed ----
const layouts: [string, string][] = [['a register', reg], ['with a dash where there is no tax', reg.replace(/\|(\d+(?:\.\d+)?)\|([\d.]+)\|per trip/g, (all, tax: string, total: string, at: number) => (at % 2 ? all : `|-|${total}|per trip`))], ['tax named for the bill', reg.replace('|GST|', '|Bill GST|')]];
for (const [name, file] of layouts) {
  const all = prospectColumns(t(file), 'invoices').headers;
  const quiet = all.filter((h) => /GST|Total|Freight|Halting|Loading/.test(h)).flatMap((invoice) => all.flatMap((amount) => ['', ...all].flatMap((charge) => {
    const x = run(file, { invoice, amount, charge });
    return x.read.items.length && !x.r.held ? [`${invoice} / ${amount} / ${charge}`] : [];
  })));
  ok(`${name}: money as the bill number is always said`, !quiet.length, `${quiet.length}: ${quiet.slice(0, 4).join(' ; ')}`);
}

// ---- a column that is no shipment reference ----
const refs = `Supplier|Bill No|Bill Date|LR No|Paid|Freight|Total\n${rows(10, (i) => `${S}|H${i}|${day(i)}|LR${i}|Yes|${18000 + 1000 * (i >> 1)}|${18000 + 1000 * (i >> 1)}`)}`;
for (const ref of ['Paid', 'Freight', 'Total']) for (const charge of ['', 'Paid', 'LR No']) {
  const x = run(refs, { ref, charge });
  ok(`“${ref}” as the shipment reference, “${charge}” as the charge: nothing claimed`, !x.found && (!x.read.items.length || /not shipment references/.test(x.r.held?.cause ?? '')), say(x));
}
ok('a reference of letters and numbers is one', !run(refs, { ref: 'LR No' }).r.held);
done();
