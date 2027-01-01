// The free invoice check on freight files as companies keep them (#1628): each file's answer was worked out by hand first.
import { ORDINARY } from './_ordinaryfiles';
import { auditProspect, guessProspect, headline, NOT_INVOICES, NOT_RIGHT, pricesIn, PROSPECT_FIELDS, prospectTable, readProspectInvoices, readProspectRates, reportSheets } from '../../src/kernel/prospect';
import { guessMapping } from '../../src/kernel/sheets';
import { ok, done } from './_ok';

const NOW = Date.UTC(2026, 11, 28);
for (const o of ORDINARY) {
  const pack = guessProspect({ invoices: o.invoices, rates: o.rates }, false);
  const errors = [...pack.errors.invoices, ...pack.errors.rates].map((e) => `${e.row}: ${e.msg}`);
  ok(`${o.name}: every row is read`, errors.length === (o.answer.leftOut ?? 0) && pack.lines.length === o.answer.lines, `${pack.lines.length} lines; ${errors.join('; ')}`);
  const r = auditProspect({ ...pack, listsAll: o.listsAll }, NOW);
  const key = (x: readonly (string | number)[]) => x.join(' ');
  const same = (a: string[], b: string[]) => a.slice().sort().join('|') === b.slice().sort().join('|');
  const found = r.findings.map((f) => key([f.invoice, f.kind, f.recoverable]));
  ok(`${o.name}: what can be claimed is right`, same(found, o.answer.found.map(key)), found.join(' | '));
  const asked = r.queries.filter((q) => q.kind !== 'hold' && q.kind !== 'sent-twice').map((q) => key([q.invoice, q.amount]));
  ok(`${o.name}: what is asked about is right`, same(asked, (o.answer.asked ?? []).map(key)), r.queries.map((q) => `${q.invoice} ${q.kind} ${q.amount} ${q.why}`).join(' | '));
  if (o.answer.routes) ok(`${o.name}: the route is read only where it is a lane in the rates`, r.routes?.length === o.answer.routes, JSON.stringify(r.routes));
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
ok('a small share is a finding on a few bills, and asked about when it is on most of many', share(1000, 3).findings.length === 3 && !share(1000, 3).held && !share(1000, 6).findings.length && share(1000, 6).queries.some((q) => q.kind === 'odd'));

// ---- files from the accounts side (#1636) ----
const of = (name: string) => ORDINARY.find((x) => x.name === name)!;
const run = (o: { invoices: string[][]; rates: string[][] }) => auditProspect(guessProspect(o, false), NOW);
const told = run(of('an accounts register with the route in the description'));
ok('the page is told which routes came from the description', told.routes?.length === 1 && told.routes[0].invoice === '77' && told.routes[0].route === 'Bhiwandi to Nashik' && told.coverage.some((c) => /read from the description.*invoice 77, Bhiwandi to Nashik/.test(c)), JSON.stringify([told.routes, told.coverage]));
ok('a missing reference is never made up', ![...told.findings, ...told.queries, ...told.unchecked].some((x) => /NO REF/.test(JSON.stringify({ ...x, id: '' }))));
ok('prices with no route count as not checked, and nothing is held back for it', !told.held && told.uncheckedInr === 44000 && /not be checked/.test(told.lineErrors.text), `${told.uncheckedInr} ${told.lineErrors.text}`);
ok('no exchange rates in the notes of a rupee file, and rates are called agreed rates', !told.assumptions.some((a) => /US dollar/.test(a)) && /against 1 agreed rate\./.test(told.coverage[0]) && run(of('sea tariff by port, dollars and rupees in one file')).assumptions.some((a) => /US dollar/.test(a)), told.coverage[0]);
const fbl = readProspectInvoices(of('a vendor line item list from SAP').invoices, guessMapping(prospectTable(of('a vendor line item list from SAP').invoices, 'invoices').headers, PROSPECT_FIELDS.invoices.fields));
ok('a SAP list says what was done to it, and its credit stays a credit', fbl.readAs?.notes?.length === 2 && fbl.items.map((x) => x.amount).join() === '47200,47200,47200,-5900', JSON.stringify([fbl.readAs, fbl.items.map((x) => x.amount)]));
const positive = of('a vendor line item list from SAP').invoices.map((r) => r.map((c) => (/00-$/.test(c) ? c.slice(0, -1) : c === '5,900.00' ? '5,900.00-' : c)));
ok('the same list with bills positive and the credit negative reads the same', guessProspect({ invoices: positive, rates: of('a vendor line item list from SAP').rates }, false).lines.map((x) => x.amount).join() === '47200,47200,47200,-5900');
const junk = readProspectInvoices([['Name', 'City'], ['Ravi', 'Pune']], guessMapping(['Name', 'City'], PROSPECT_FIELDS.invoices.fields));
ok('a list of people is refused in plain words', !junk.items.length && junk.errors.length === 1 && junk.errors[0].msg === NOT_INVOICES);
const again = run({ invoices: [['Bill No', 'Bill Date', 'Transporter', 'LR No', 'From', 'To', 'Freight', 'GST', 'Total'], ['S-1', '02/11/2026', 'Tamarind Roadlines', 'LR1', 'Pune', 'Delhi', '45000', '2250', '47250'], ['S-4', '09/11/2026', 'Tamarind Roadlines', 'LR1', 'Pune', 'Delhi', '45000', '2250', '47250']], rates: [['Transporter', 'From', 'To', 'Rate'], ['Tamarind Roadlines', 'Pune', 'Delhi', '45000']] });
ok('a bill whose lines are all findings is not listed again as a look-alike', again.findings.length === 1 && again.findings[0].kind === 'duplicate' && !again.queries.length, JSON.stringify(again.queries));
ok('sent again under another number, it is one finding for the whole bill with its tax', again.findings[0].recoverable === 47250 && again.findings[0].billed === 47250 && /^Already billed on invoice S-1/.test(again.findings[0].evidence) && again.byCarrier[0].recoverableInr === 47250, JSON.stringify(again.findings));
const part = run({ invoices: [['Bill No', 'Bill Date', 'Transporter', 'LR No', 'From', 'To', 'Freight', 'Loading', 'GST', 'Total'], ['S-1', '02/11/2026', 'Tamarind Roadlines', 'LR1', 'Pune', 'Delhi', '45000', '', '2250', '47250'], ['S-4', '09/11/2026', 'Tamarind Roadlines', 'LR1', 'Pune', 'Delhi', '45000', '800', '2290', '48090']], rates: [['Transporter', 'From', 'To', 'Rate', 'Loading'], ['Tamarind Roadlines', 'Pune', 'Delhi', '45000', '800']] });
ok('when only some of it repeats, it is that line, before tax, and says so', part.findings.length === 1 && part.findings[0].recoverable === 45000 && /this is the line alone, before tax/.test(part.findings[0].evidence), JSON.stringify(part.findings));
const reg = run(ORDINARY[0]).findings.find((f) => f.kind === 'duplicate')!;
ok('a bill in the register twice names both rows', /row 2 and row 4/.test(reg.evidence) && reg.rows?.join() === '4' && reg.billed === 63578.4, reg.evidence);

// ---- a rate in the words and units it was given in ----
const tonne = run(of('a rate per tonne, reverse charge, no tax')).findings[0].evidence;
ok('a tonne rate is shown per tonne', /^Agreed rate: ₹2,150 per tonne × 18\./.test(tonne), tonne);
const seal = run(of('sea export, two GST rates on one invoice'));
ok('a charge is shown per what the file says', /₹425 per seal/.test(seal.findings[0].evidence), seal.findings[0].evidence);
const bareSeal = run({ invoices: of('sea export, two GST rates on one invoice').invoices, rates: of('sea export, two GST rates on one invoice').rates.map((r) => r.filter((_, i) => i !== 5)) }).findings[0].evidence;
ok('and per nothing when it says nothing', /₹425\./.test(bareSeal) && !/per (?:container|shipment|seal)/.test(bareSeal), bareSeal);
ok('ten prices for three sizes are ten rates', /against 10 agreed rates\./.test(seal.coverage[0]) && pricesIn(guessProspect(of('sea export, two GST rates on one invoice'), false).rates) === 10, seal.coverage[0]);
const every = [...ORDINARY.map((x) => run(x))].flatMap((x) => [...x.findings, ...x.queries].map((f) => ('evidence' in f ? f.evidence : f.why)));
ok('no evidence speaks of a rate card version', !every.some((e) => /rate card v|rate sheet v/i.test(e)), every.find((e) => /rate card v|rate sheet v/i.test(e)));
const two = run({ ...of('dollar bills with no currency') });
ok('two lines are both lines', /both freight lines are billed/.test(two.held?.cause ?? ''), two.held?.cause);
const holds = (freight: string, more: string[][] = [], reverse = '') => { const h = ['Bill No', 'Bill Date', 'Transporter', 'LR No', 'From', 'To', 'Particulars', 'Amount']; const x = run({ invoices: [h, ['H-1', '05/11/2026', 'Tamarind Roadlines', 'LR1', 'Pune', 'Delhi', 'Freight', freight], ...more], rates: [['Transporter', 'From', 'To', 'Rate', 'Reverse charge'], ['Tamarind Roadlines', 'Pune', 'Delhi', '40000', reverse]] }); return `${x.findings.length} ${x.queries.length}`; };
ok('exactly 5 or 18% above the rate in a file with no tax is asked about', holds('42000') === '0 1' && holds('47200') === '0 1');
ok('12% above it is a finding, as is 5% where the file shows tax or the carrier bills none', holds('44800') === '1 0' && holds('42000', [['H-2', '06/11/2026', 'Tamarind Roadlines', 'LR2', 'Pune', 'Delhi', 'Freight', '40000'], ['H-2', '06/11/2026', 'Tamarind Roadlines', 'LR2', 'Pune', 'Delhi', 'GST', '2000']]) === '1 0' && holds('42000', [], 'Yes') === '1 0', [holds('44800'), holds('42000', [], 'Yes')].join());
const others = run({ invoices: [['Bill No', 'Bill Date', 'Transporter', 'Freight', 'GST', 'Total'], ['9', '02/11/2026', 'Tamarind Roadlines', '45000', '2250', '47250'], ['9', '02/11/2026', 'Copperpod Transport', '45000', '2250', '47250']], rates: of('a register with a route and no shipment reference').rates });
ok('one number from two carriers is two bills', !others.findings.length && !others.queries.length && others.counts.invoices === 2, JSON.stringify([others.findings, others.queries]));
done();
