// The free invoice check on freight files as companies keep them (#1628): each file's answer was worked out by hand first.
import { ORDINARY } from './_ordinaryfiles';
import { auditProspect, guessProspect, headline, NOT_RIGHT, PROSPECT_FIELDS, prospectTable, readProspectInvoices, readProspectRates, reportSheets } from '../../src/kernel/prospect';
import { guessMapping } from '../../src/kernel/sheets';
import { ok, done } from './_ok';

const NOW = Date.UTC(2026, 11, 28);
for (const o of ORDINARY) {
  const pack = guessProspect({ invoices: o.invoices, rates: o.rates }, false);
  const errors = [...pack.errors.invoices, ...pack.errors.rates].map((e) => `${e.row}: ${e.msg}`);
  ok(`${o.name}: every row is read`, !errors.length && pack.lines.length === o.answer.lines, `${pack.lines.length} lines; ${errors.join('; ')}`);
  const r = auditProspect({ ...pack, listsAll: o.listsAll }, NOW);
  const key = (x: readonly (string | number)[]) => x.join(' ');
  const same = (a: string[], b: string[]) => a.slice().sort().join('|') === b.slice().sort().join('|');
  const found = r.findings.map((f) => key([f.invoice, f.kind, f.recoverable]));
  ok(`${o.name}: what can be claimed is right`, same(found, o.answer.found.map(key)), found.join(' | '));
  const asked = r.queries.filter((q) => q.kind !== 'hold' && q.kind !== 'sent-twice').map((q) => key([q.invoice, q.amount]));
  ok(`${o.name}: what is asked about is right`, same(asked, (o.answer.asked ?? []).map(key)), r.queries.map((q) => `${q.invoice} ${q.kind} ${q.amount} ${q.why}`).join(' | '));
  const why = (o.answer.notChecked ?? []).map(([reason, n]) => ({ reason, n, got: r.unchecked.filter((u) => u.reason.startsWith(reason)).length }));
  ok(`${o.name}: what is not checked says why`, why.every((x) => x.n === x.got) && (!!o.answer.withheld || r.unchecked.length === why.reduce((a, x) => a + x.n, 0)), r.unchecked.map((u) => `${u.invoice} ${u.charge}: ${u.reason}`).join(' | '));
  ok(`${o.name}: ${o.answer.withheld ? 'no figure is given, with the cause' : 'the result stands'}`, o.answer.withheld ? o.answer.withheld.test(`${r.held?.cause} ${r.held?.fix}`) && r.recoverableInr === 0 && r.byCarrier.every((c) => !c.recoverableInr) : !r.held, JSON.stringify(r.held));
}

// ---- a wrong column is refused, with the column, the field and the reason ----
const register = ORDINARY[0].invoices, lined = ORDINARY.find((o) => o.name === 'no vehicle on the bill')!.invoices;
const read = (rows: string[][], change: Record<string, string>) => readProspectInvoices(rows, { ...guessMapping(prospectTable(rows, 'invoices').headers, PROSPECT_FIELDS.invoices.fields), equipment: '', ...change });
const trucks = read(register, { charge: 'Vehicle Type' });
ok('trucks chosen as the charge are refused', !trucks.items.length && trucks.refused?.column === 'Vehicle Type' && trucks.refused.field === 'charge' && /“32 FT MXL” and “20 FT”, which are not charges/.test(trucks.refused.why) && trucks.errors[0].msg === trucks.refused.why, JSON.stringify(trucks.refused));
const twice = read(lined, { ref: 'Bill No' });
ok('one column for two fields is refused', !twice.items.length && /chosen for both/.test(twice.refused?.why ?? ''), JSON.stringify(twice.refused));
const withTotal = [['Bill No', 'Bill Date', 'Transporter', 'LR No', 'From', 'To', 'Particulars', 'Amount', 'Bill Total'], ...['Freight|40000', 'Loading|1500', 'Toll|950'].map((x) => ['B-1', '05/11/2026', 'Copperpod Transport', 'LR9', 'Pune', 'Chennai', ...x.split('|'), '42450'])];
const totals = read(withTotal, { amount: 'Bill Total', total: '' });
ok('a bill’s total chosen as the amount is refused', !totals.items.length && totals.refused?.field === 'amount', JSON.stringify(totals.refused));
ok('and the right columns are read', read(withTotal, {}).items.length === 3);
const as = read(register, {}).readAs;
ok('the page is told what a register was read as', as?.bills === 3 && as.chargesEach === 4 && as.charges.join() === 'Basic Freight,Loading,Detention,FSC' && as.tax.join() === 'CGST,SGST' && as.leftOut.join() === 'TDS,Net Payable' && as.total === 'Bill Amount', JSON.stringify(as));
const cards = (o: (typeof ORDINARY)[number]) => { const t = prospectTable(o.rates, 'rates'); return readProspectRates(o.rates, guessMapping(t.headers, PROSPECT_FIELDS.rates.fields)); };
ok('the list of what was not checked names the charges', auditProspect(guessProspect(ORDINARY[1], false), NOW).uncheckedByReason.map((u) => u.reason).join() === 'Your rate file doesn’t mention “Loading or unloading”');
ok('the page is told to ask when the rate file lists only freight', !!cards(ORDINARY[1]).askListsAll && !cards(ORDINARY[0]).askListsAll);

// ---- GST on one invoice: what is usual passes, above 18% of everything is claimed, anything else is asked about ----
const gst = (lines: [string, number][], date = '05-Nov-2026') => {
  const rows = [['Invoice No', 'Carrier', 'Invoice Date', 'Reference', 'From', 'To', 'Particulars', 'Amount'], ...lines.map(([c, a]) => ['G-1', 'Marrowby Line', date, 'MRBU4403861', 'Nhava Sheva', 'Rotterdam', c, String(a)])];
  const rates = [['Carrier', 'From', 'To', 'Charge', 'Rate'], ...lines.filter(([c]) => !/gst/i.test(c)).map(([c, a]) => ['Marrowby Line', 'Nhava Sheva', 'Rotterdam', c, String(a)])];
  const r = auditProspect(guessProspect({ invoices: rows, rates }, false), NOW);
  return [...r.findings.map((f) => `${f.kind} ${f.recoverable}`), ...r.queries.map((q) => `ask ${q.kind} ${q.amount}`)].join('; ');
};
const sea: [string, number][] = [['Ocean freight', 100000], ['Terminal handling', 15000], ['Documentation fee', 5000]];
const cases: [string, [string, number][], string, string?][] = [
  ['5% on freight and 18% on the rest, one tax line', [...sea, ['GST', 8600]], ''],
  ['the same in two tax lines', [...sea, ['GST 5%', 5000], ['GST 18%', 3600]], ''],
  ['the same as CGST and SGST', [['Ocean freight', 100000], ['Terminal handling', 20000], ['CGST 2.5%', 2500], ['SGST 2.5%', 2500], ['CGST 9%', 1800], ['SGST 9%', 1800]], ''],
  ['more local charges than freight', [['Ocean freight', 20000], ['Terminal handling', 60000], ['GST', 11800]], ''],
  ['a cost passed on with no tax', [['Ocean freight', 100000], ['Terminal handling', 10000], ['GST', 5000]], ''],
  ['18% on everything', [...sea, ['GST', 21600]], ''],
  ['no tax at all', sea, ''],
  ['28% on everything', [...sea, ['GST', 33600]], 'gst 12000'],
  ['tax that fits nothing', [...sea, ['GST', 12000]], 'ask gst 3400'],
  ['12% before 22 September 2025', [...sea, ['GST', 14400]], '', '21-Sep-2025'],
  ['12% from that day', [...sea, ['GST', 14400]], 'ask gst 5800', '22-Sep-2025'],
];
for (const [name, lines, want, date] of cases) ok(`GST: ${name}`, gst(lines, date) === want, gst(lines, date));

// ---- what is held back is held back everywhere ----
const o = ORDINARY.find((x) => x.name === 'dollar rates with no currency')!;
const back = auditProspect(guessProspect({ invoices: [...o.invoices, o.invoices[1]], rates: o.rates }, false), NOW);
const book = JSON.stringify(reportSheets(back, 'Made-up exporter').map((s) => [s.title, s.note, s.rows]));
ok('a bill sent twice is still listed, with no total', !!back.held && back.queries.some((q) => q.kind === 'sent-twice') && back.queriesInr === 0 && back.recoverableInr === 0 && !back.findings.length);
ok('the workbook says so and gives no figure to claim', headline(back) === NOT_RIGHT && book.includes(NOT_RIGHT) && book.includes('times the agreed rate') && !/Recoverable on the contract|rests on/.test(book), book.slice(0, 600));
const fine = auditProspect(guessProspect(ORDINARY[0], false), NOW);
const words = { amount: 'To ask about', theAmount: 'the amount to ask about', title: 'What we found' };
ok('the words for an amount found are the page’s own', !/recoverable|recovery/i.test(reportSheets(fine, 'Made-up exporter', undefined, words).flatMap((x) => [x.title, x.note ?? '', ...x.columns.map((c) => c.label), ...x.rows.flatMap((r) => Object.values(r).map(String))]).join(' | ')) && /to ask about on/.test(headline(fine, words)), headline(fine, words));

// ---- the share of charges with no basis ----
const share = (loading: number, bills: number, freight = 40000) => {
  const invoices = [['Bill No', 'Bill Date', 'Transporter', 'LR No', 'From', 'To', 'Freight', 'Warai'], ...Array.from({ length: bills }, (_, i) => [`N-${i}`, '05/11/2026', 'Copperpod Transport', `LR${900 + i}`, 'Pune', 'Chennai', String(freight), String(loading)])];
  return auditProspect({ ...guessProspect({ invoices, rates: [['Transporter', 'From', 'To', 'Rate'], ['Copperpod Transport', 'Pune', 'Chennai', '40000']] }, false), listsAll: 'yes' }, NOW);
};
ok('on many bills, a large share with no basis is held back', /% of the money billed before tax/.test(share(20000, 6).held?.cause ?? ''), JSON.stringify(share(20000, 6).held));
ok('on a few bills with the freight right, it is asked about', !share(20000, 1).held && share(20000, 1).queries.some((q) => q.kind === 'nobasis' && q.amount === 20000) && !share(20000, 1).findings.length);
ok('a small share is a finding', share(1000, 6).findings.length === 6 && !share(1000, 6).held);
done();
