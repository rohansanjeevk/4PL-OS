// TDS on carrier payments (#385): the rate follows the carrier's PAN and transporter declaration, works on the
// invoice before GST, is fixed when a run is drafted, and shows as gross, TDS and net in runs, cash and the
// quarterly summary.
import { ok, done } from './_ok';
import { projectPay, runItems, tdsSummary, cashByWeek, tdsDepositDue } from '../../src/kernel/payables';
import { DEFAULT_TDS_RATES, fyOf, fyQuarter, projectTds, taxableInr, tdsAmount, tdsRule, validFy, cleanRates } from '../../src/kernel/tds';
import { allows } from '../../src/kernel/roles';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';
import { weekStart } from '../../src/kernel/allocation';

const D = 864e5;
const now = Date.UTC(2026, 11, 16, 6); // 16 Dec 2026, FY 2026-27, Q3
let t = 1;
const E = (x: any) => ({ id: 'e' + t, aggregateId: '_pay', shipmentId: '_pay', occurredAt: t, recordedAt: t++, source: 'manual', actor: 'u', ...x }) as any;
// a carrier invoice: freight 10,000 and GST (TAX) 1,800, approved in full
const inv = (id: string, partyId: string) => ({ id, number: id.toUpperCase(), partyId, date: now - 25 * D, ccy: 'INR', lines: [{ n: 1, code: 'BASE', description: 'Freight', ref: '', amount: 10000 }, { n: 2, code: 'TAX', description: 'GST', ref: '', amount: 1800 }], total: 11800, status: 'Approved', approvedAmount: 11800 }) as any;
const invoices = [inv('decl', 'TCI'), inv('pan', 'VRL'), inv('nopan', 'DLV'), inv('indiv', 'OWN'), inv('none', 'MAEU')];
const tax = [
  E({ type: 'CARRIER_TAX_SET', partyId: 'TCI', entity: 'other', panHeld: true, declarationFy: '2026-27' }),
  E({ type: 'CARRIER_TAX_SET', partyId: 'VRL', entity: 'other', panHeld: true, declarationFy: null }),
  E({ type: 'CARRIER_TAX_SET', partyId: 'DLV', entity: 'other', panHeld: false }),
  E({ type: 'CARRIER_TAX_SET', partyId: 'OWN', entity: 'individual', panHeld: true }),
];

// ---------- the year, the quarter, the rules ----------
ok('the financial year runs April to March, by the date in India', fyOf(now) === '2026-27' && fyOf(Date.UTC(2027, 2, 31, 12)) === '2026-27' && fyOf(Date.UTC(2027, 2, 31, 19)) === '2027-28' && fyOf(Date.UTC(2026, 3, 1)) === '2026-27');
ok('quarters: April to June is Q1, January to March is Q4', fyQuarter(Date.UTC(2026, 4, 1)) === 1 && fyQuarter(now) === 3 && fyQuarter(Date.UTC(2027, 1, 1)) === 4);
ok('a financial year is written 2026-27', validFy('2026-27') && !validFy('2026-28') && !validFy('2026') && !validFy(null));
ok('default rates: 1%, 2% and 20%', DEFAULT_TDS_RATES.individual === 1 && DEFAULT_TDS_RATES.other === 2 && DEFAULT_TDS_RATES.noPan === 20);
ok('rates outside 0 to 50% fall back to the default', cleanRates({ individual: -1, other: 99, noPan: 30 }).individual === 1 && cleanRates({ other: 99 }).other === 2 && cleanRates({ noPan: 30 }).noPan === 30);
const td = projectTds(tax);
ok('a carrier with a declaration for the year and a PAN: no deduction', tdsRule(td.carriers.get('TCI'), td.rates, now).pct === 0 && tdsRule(td.carriers.get('TCI'), td.rates, now).basis === 'declaration');
ok('the declaration covers its own year only', tdsRule(td.carriers.get('TCI'), td.rates, Date.UTC(2027, 4, 1)).pct === 2);
ok('a company with a PAN: 2%', tdsRule(td.carriers.get('VRL'), td.rates, now).pct === 2);
ok('no PAN: 20%', tdsRule(td.carriers.get('DLV'), td.rates, now).pct === 20 && tdsRule(td.carriers.get('DLV'), td.rates, now).basis === 'no PAN');
ok('an individual with a PAN: 1%', tdsRule(td.carriers.get('OWN'), td.rates, now).pct === 1);
ok('nothing recorded: no deduction, flagged', tdsRule(undefined, td.rates, now).pct === 0 && tdsRule(undefined, td.rates, now).basis === 'not recorded');
const noPanDecl = projectTds([E({ type: 'CARRIER_TAX_SET', partyId: 'X', entity: 'other', panHeld: false, declarationFy: '2026-27' })]);
ok('a declaration without a PAN does not exempt', tdsRule(noPanDecl.carriers.get('X'), noPanDecl.rates, now).pct === 20);
ok('TDS works on the invoice before GST, rounded to the rupee', taxableInr(invoices[0]) === 10000 && tdsAmount(10000, { pct: 2, basis: 'other' }) === 200 && tdsAmount(1234.5, { pct: 1, basis: 'individual' }) === 12);
ok('a part-approved invoice keeps the same GST share', taxableInr({ ...invoices[0], approvedAmount: 5900 }) === 5000);

// ---------- payables, the run, the summary ----------
let st = projectPay(tax, invoices, [], now);
const p = (id: string) => st.payables.find((x) => x.invoiceId === id)!;
ok('each payable shows gross, TDS and net', p('pan').amountInr === 11800 && p('pan').tdsInr === 200 && p('pan').netInr === 11600);
ok('with a declaration the net is the gross', p('decl').tdsInr === 0 && p('decl').netInr === 11800);
ok('without a PAN: 20% of 10,000', p('nopan').tdsInr === 2000 && p('nopan').netInr === 9800);
const payOn = now + 2 * D;
const items = runItems(st, st.payables, payOn);
ok('a run fixes each invoice\'s TDS and rate', items.find((x) => x.invoiceId === 'indiv')!.tdsInr === 100 && items.find((x) => x.invoiceId === 'indiv')!.tdsPct === 1);
const run = E({ type: 'PAYRUN_DRAFTED', run: { id: 'r1', number: 'PAY-1', payOn, items } });
st = projectPay([...tax, run, E({ type: 'PAYRUN_DECIDED', runId: 'r1', decision: 'approved' })], invoices, [], now);
const r = st.runs[0];
ok('the run shows gross, TDS and net', r.totalInr === 59000 && r.tdsInr === 0 + 200 + 2000 + 100 + 0 && r.netInr === 59000 - 2300, JSON.stringify({ g: r.totalInr, t: r.tdsInr, n: r.netInr }));
// the carrier's details change after the run: the run keeps what it fixed
st = projectPay([...tax, run, E({ type: 'PAYRUN_DECIDED', runId: 'r1', decision: 'approved' }), E({ type: 'CARRIER_TAX_SET', partyId: 'VRL', entity: 'other', panHeld: false })], invoices, [], now);
ok('a later change of details does not rewrite a drafted run', st.runs[0].tdsInr === 2300 && st.payables.find((x) => x.invoiceId === 'pan')!.tdsInr === 200);
const bad = projectPay([...tax, E({ type: 'PAYRUN_DRAFTED', run: { id: 'r2', number: 'PAY-2', payOn, items: [{ invoiceId: 'pan', amountInr: 11800, tdsInr: 20000 }] } })], invoices, [], now);
ok('a run whose TDS is more than the payment is refused', bad.runs.length === 0);
const sum = tdsSummary(st, '2026-27');
const row = (id: string) => sum.find((x) => x.partyId === id)!;
ok('the summary puts the run in Q3 of FY 2026-27, per carrier', sum.length === 5 && sum.every((x) => x.quarter === 3));
ok('the summary shows the right TDS and net', row('DLV').tdsInr === 2000 && row('DLV').netInr === 9800 && row('VRL').rates.join() === '2' && row('TCI').tdsInr === 0 && row('TCI').netInr === 11800);
ok('another year is empty', tdsSummary(st, '2025-26').length === 0);

// ---------- cash: net to carriers, TDS on the 7th of the next month ----------
ok('TDS on a December payment is due on 7 January, by the date in India', new Date(tdsDepositDue(payOn) + 5.5 * 36e5).toISOString().slice(0, 10) === '2027-01-07');
const open = projectPay(tax, invoices, [], now);
const weeks = cashByWeek(open, now, 8);
const outNet = weeks.reduce((a, w) => a + w.outInr, 0);
const tdsOut = weeks.reduce((a, w) => a + w.tdsInr, 0);
ok('cash by week pays carriers the net and deposits the TDS separately', Math.round(outNet) === 59000 - 2300 && tdsOut === 2300);
const jan = weeks.find((w) => w.tdsInr > 0)!;
ok('the TDS lands in the week of the 7th', jan.week === weekStart(tdsDepositDue(now + 5 * D)), `${new Date(jan.week).toISOString()}`);
ok('net cash counts both', weeks.every((w) => Math.abs(w.netInr - (w.inInr - w.outInr - w.tdsInr)) < 0.01));

// ---------- who may change it, and the one definition ----------
ok('only an admin sets a carrier\'s tax details or the rates', !allows('contributor', 'CARRIER_TAX_SET') && allows('admin', 'CARRIER_TAX_SET') && !allows('contributor', 'TDS_RATES_SET'));
ok('TDS has one definition in metrics.ts', /section 194C/.test(OTHER_DEFINITIONS.tds.definition) && /less TDS/.test(OTHER_DEFINITIONS.payablesCash.definition));

done();
