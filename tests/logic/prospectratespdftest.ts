// Rate agreements as PDFs in the free audit (#1402), with made-up agreements only: the practice prospect's rates as PDFs
// give the same findings as its Excel sheet; a clause that names a charge is a row or is listed; what the document does not
// say is asked for; what cannot be read is refused with a reason; and fifteen sheets in other layouts are marked against
// what their pages say, with no value read that the page does not give.
import { readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { placedPages } from './_pdf';
import { scoreRates, type Truth } from './_ratescore';
import { pdfFromPages, samplePdfInvoices, type Drawn } from '../../src/kernel/prospectpdfsample';
import { sampleRatePdfs } from '../../src/kernel/prospectratespdfsample';
import { POOR_SCAN, type PlacedPage } from '../../src/kernel/prospectpdf';
import { addRatePdfs, blankRate, canConfirmRates, checkRates, IS_AN_INVOICE, NOT_A_RATE_SHEET, rateRows, readRatesPdf, type PdfAgreement } from '../../src/kernel/prospectratespdf';
import { auditProspect, guessProspect, MINIMUM_UNKNOWN, readProspectRates, type ProspectReport } from '../../src/kernel/prospect';
import { sampleProspect } from '../../src/kernel/prospectsample';

const now = Date.UTC(2026, 11, 19, 6, 30);
const read = async (name: string, bytes: Uint8Array) => readRatesPdf(name, await placedPages(bytes));
/** A page of text lines, each a list of [x, text]; a string is one line at the left. */
const page = (...lines: (string | [number, string][])[]): Drawn[] => lines.flatMap((l, i) => (typeof l === 'string' ? [{ t: l, x: 40, y: 60 + i * 20 }] : l.map(([x, t]) => ({ t, x, y: 60 + i * 20 }))));
const sheet = (name: string, ...lines: (string | [number, string][])[]) => read(name, pdfFromPages([page(...lines)]));
const problems = (a: PdfAgreement) => checkRates([a])[a.id];
const table = (all: PdfAgreement[]) => {
  const t = rateRows(all);
  return readProspectRates(t.rows, t.map);
};

// ---- the practice prospect's agreements, as PDFs and as Excel ----
const pack = sampleProspect(now);
const samples: PdfAgreement[] = [];
for (const s of sampleRatePdfs(now)) samples.push(await read(s.name, s.bytes));
ok('each sample agreement is read, with its own carrier', samples.every((a) => !a.refused) && samples.map((a) => a.head.carrier).join('; ') === sampleRatePdfs(now).map((s) => s.carrier).join('; '), samples.map((a) => a.head.carrier).join('; '));
ok('what an unlisted charge means is asked for where the agreement does not say, and nothing else is', samples.map((a) => problems(a).head.length).join() === '0,1,1,1' && samples.every((a) => !Object.keys(problems(a).rows).length && !problems(a).open) && !canConfirmRates(samples), JSON.stringify(samples.map(problems)));
const answered = samples.map((a) => ({ ...a, others: a.others ?? ('none' as const) }));
ok('answered, they can be confirmed', canConfirmRates(answered), JSON.stringify(checkRates(answered)));
const viaExcel = auditProspect(guessProspect(pack, true), now);
const viaPdf = auditProspect({ ...guessProspect(pack, true), rates: table(answered).items }, now);
const list = (r: ProspectReport) => r.findings.map((f) => [f.kind, f.basis, f.invoice, f.ref, f.row, f.billed.toFixed(2), f.expected?.toFixed(2), f.recoverable.toFixed(2), f.ccy].join(' ')).sort();
const [a, b] = [list(viaExcel), list(viaPdf)];
ok('the agreements as PDFs give the same findings as the same rates in Excel', a.length > 10 && JSON.stringify(a) === JSON.stringify(b), `${a.length} and ${b.length}; Excel only: ${a.filter((x) => !b.includes(x)).slice(0, 4).join(' | ')}; PDF only: ${b.filter((x) => !a.includes(x)).slice(0, 4).join(' | ')}`);
const sums = (r: ProspectReport) => JSON.stringify([r.billedInr, r.checkedInr, r.recoverableInr, r.unchecked, r.queries, r.lineErrors]);
ok('and the same amounts checked, recoverable and not checked', sums(viaExcel) === sums(viaPdf));
const other = auditProspect({ ...guessProspect(pack, true), rates: table(samples.map((x) => ({ ...x, others: 'open' as const }))).items }, now);
ok('told that unlisted charges may be allowed, none is a finding and each is listed as not checked', other.byKind.find((k) => k.kind === 'nobasis')!.n === 0 && viaExcel.byKind.find((k) => k.kind === 'nobasis')!.n > 0 && other.unchecked.length > viaExcel.unchecked.length, JSON.stringify(other.byKind));

// ---- fifteen layouts, marked against their pages ----
const dir = 'tests/fixtures/rates';
const truth = JSON.parse(readFileSync(`${dir}/truth.json`, 'utf8')) as Record<string, Truth & { right: number }>;
const made: Record<string, PdfAgreement> = {};
for (const [name, t] of Object.entries(truth)) {
  const x = (made[name] = await read(name, new Uint8Array(readFileSync(`${dir}/${name}`))));
  const s = scoreRates(x, t);
  // Three Pune-area rows now ask for confirmation rather than assuming the named district is the plant.
  const minRight = name === 'road-letter.pdf' ? t.right - 3 : t.right;
  ok(`${name}: ${s.right} of ${s.total} right, ${s.asked} with something to ask, ${s.missed.length} missed, ${s.wrong.length} wrong`, !x.refused && !s.wrong.length && s.right >= minRight && (name !== 'road-letter.pdf' || s.asked >= 3) && s.right + s.asked + s.missed.length === s.total, [...s.wrong, ...s.missed].join(' | '));
}
ok('a minimum after a charge in one sentence is that charge’s', made['air-routes.pdf'].rows.some((r) => /Handling/.test(r.cells.charge ?? '') && r.cells.min === 'INR 900') && !made['air-routes.pdf'].head.min, JSON.stringify(made['air-routes.pdf'].rows.map((r) => r.cells)));
ok('a charge that goes up with the days is listed, not made one figure', made['ocean-sideways.pdf'].clauses.some((c) => c.charge === 'Demurrage' && /changes with the days/.test(c.why) && c.answer === 'open' && c.locked) && !made['ocean-sideways.pdf'].rows.some((r) => r.cells.charge === 'Demurrage'));
ok('rates by weight break are kept as steps, and none of them reaches the audit as a rate', made['air-tariff.pdf'].rows.filter((r) => !r.cells.charge).every((r) => r.use && r.step) && table([made['air-tariff.pdf']]).items.filter((r) => r.code === 'BASE').every((r) => r.per === 'clause' && r.rate == null));
ok('charges printed after the last of several lanes are not given to that lane', made['ocean-blocks.pdf'].rows.filter((r) => r.cells.charge).every((r) => r.needLane && !r.cells.origin));

const piped = await sheet('piped.pdf', 'Carrier: Test Lines', 'Valid from 1 April 2026 to 31 March 2027.', 'POL: Mundra', 'POD: Hamburg', '20GP: USD 1,320', 'POL: Mundra | Adani', 'POD: Jebel Ali', '20GP: USD 275', 'BAF: USD 145 per container');
const baf = piped.rows.find((r) => r.cells.charge);
ok('a lane whose place is printed with a bar is named with both its ends', !!baf?.needLane && baf.unsure!.includes('the last lane, Mundra | Adani to Jebel Ali, and'), JSON.stringify(piped.rows));
const lanesOf = (a: PdfAgreement) => a.rows.filter((r) => !r.cells.charge).map((r) => `${r.cells.origin ?? a.head.origin} to ${r.cells.destination ?? a.head.destination} ${r.cells.rate}`).join('; ');
ok('a price printed right above the next lane stays with its own', lanesOf(piped) === 'Mundra to Hamburg 1,320; Mundra | Adani to Jebel Ali 275', lanesOf(piped));
const apart = await sheet('apart.pdf', 'Carrier: Test Lines', 'Valid from 1 April 2026 to 31 March 2027.', 'POL: Mundra', '', '', '', 'POD: Hamburg', '20GP: USD 1,320', 'POL: Chennai port', '', '', '', 'POD: Jebel Ali', '20GP: USD 275', 'POD: Singapore', '20GP: USD 310', 'Route: Mundra to Rotterdam', '20GP: USD 1,400', 'Route: Mundra to Singapore', '20GP: USD 350');
ok('so do prices under lanes printed in other ways', lanesOf(apart) === 'Mundra to Hamburg 1,320; Chennai port to Jebel Ali 275; Chennai port to Singapore 310; Mundra to Rotterdam 1,400; Mundra to Singapore 350', lanesOf(apart));
const oceanText = (await placedPages(sampleRatePdfs(now)[0].bytes))[0].items.map((i) => i.s);
ok('the sample ocean agreement prints both its periods in words', oceanText.filter((t) => /^Rates valid from \d\d-[A-Z][a-z]{2}-\d{4} to \d\d-[A-Z][a-z]{2}-\d{4}$/.test(t)).length === 2, oceanText.filter((t) => /valid/.test(t)).join('; '));

// ---- clauses in a sentence ----
const rate = 'Freight from Pune to Chennai port is INR 40,000 per trip for a 32 ft MXL.';
const said = async (s: string) => sheet('clause.pdf', 'Carrier: Test Roadways', 'Valid from 1 April 2026 to 31 March 2027.', rate, s);
const clause = async (s: string) => {
  const x = await said(s);
  return { rows: x.rows.filter((r) => r.cells.charge).map((r) => `${r.cells.charge} ${r.cells.rate ?? ''} ${r.cells.per ?? ''} ${r.cells.free ?? ''}`.trim()), listed: x.clauses.map((c) => `${c.charge ?? ''}:${c.answer ?? ''}`), x };
};
for (const [s, rows, listed] of [
  ['Loading charges are payable at Rs. 750 per trip.', 'Loading 750 trip', ''],
  ['Fuel surcharge of 12.5% on base freight applies.', 'Fuel surcharge 12.5% percent', ''],
  ['The fuel surcharge moves with the diesel price.', 'Fuel surcharge  clause', ''],
  ['Detention is Rs. 200 per hour after 6 free hours.', 'Detention 200 hour 6', ''],
  ['The rate includes toll and unloading.', '', 'Toll:included,Unloading:included'],
  ['The rate includes toll but excludes unloading.', '', 'Toll:included,Unloading:open'],
  ['Toll will be charged extra at actuals.', '', 'Toll:open'],
  ['A congestion surcharge may apply at the discretion of the carrier.', '', 'Congestion surcharge:'],
  ['Rates are subject to change without notice.', '', ':'],
  ['No unloading charges are payable.', '', 'Unloading:included'],
] as const) {
  const c = await clause(s);
  ok(`"${s}" is ${rows ? 'read' : 'listed'}`, c.rows.join() === rows && c.listed.join() === listed, JSON.stringify([c.rows, c.listed]));
}
const unit = await clause('Loading charges are payable at Rs. 750.');
ok('an amount with no unit asks for one', Object.values(problems(unit.x).rows).flat().join() === 'Enter what the rate is charged per.', JSON.stringify(problems(unit.x)));
const maybe = (await clause('A congestion surcharge may apply at the discretion of the carrier.')).x;
const ready = { ...maybe, others: 'none' as const };
ok('a clause with no answer holds the confirmation, and an answer frees it', !canConfirmRates([ready]) && canConfirmRates([{ ...ready, clauses: ready.clauses.map((c) => ({ ...c, answer: 'none' as const })) }]), JSON.stringify(problems(ready)));

// ---- what a clause's answer does in the audit ----
const bill = (charge: string, amount: string) => [['Invoice No', 'Carrier', 'Invoice Date', 'Reference', 'From', 'To', 'Equipment', 'Particulars', 'Amount', 'Currency'], ['T/1', 'Test Roadways', '05-Jun-2026', 'LR1', 'Pune', 'Chennai port', '32 ft MXL', 'Freight', '40000', 'INR'], ['T/1', 'Test Roadways', '05-Jun-2026', 'LR1', 'Pune', 'Chennai port', '32 ft MXL', charge, amount, 'INR']];
const against = (x: PdfAgreement, charge: string, amount = '900') => auditProspect({ ...guessProspect({ invoices: bill(charge, amount), rates: pack.rates }, true), rates: table([x]).items }, now);
const toll = async (s: string) => ({ ...(await said(s)), others: 'none' as const });
const free = against(await toll('The rate includes toll.'), 'Toll charges');
const extra = against(await toll('Toll will be charged extra at actuals.'), 'Toll charges');
ok('toll that is included is a finding when it is billed', free.findings.length === 1 && free.findings[0].recoverable === 900, JSON.stringify(free.findings));
ok('toll at actuals is not a finding, and is listed as not checked', !extra.findings.length && extra.unchecked.length === 1 && /no single amount/.test(extra.unchecked[0].reason), JSON.stringify([extra.findings, extra.unchecked]));
const seal = await toll('Seal fee of Rs. 500 per trip and security charges of Rs. 300 per trip are payable.');
ok('two charges the audit has no code for are not checked against each other', seal.rows.length === 3 && !against(seal, 'Security charges', '300').findings.length, JSON.stringify([seal.rows.map((r) => r.cells), against(seal, 'Security charges', '300').findings]));

// ---- minimum charges: a line is held to the larger of the two, and to neither when the minimum is not known ----
const air = (amount: string, kg = '100', unit = '') => [['Invoice No', 'Carrier', 'Invoice Date', 'Reference', 'From', 'To', 'Mode', 'Chargeable Weight', 'Quantity', 'Unit Rate', 'Particulars', 'Amount', 'Currency'], ['A/1', 'Test Air', '05-Jun-2026', '176-10000001', 'Mumbai airport', 'Dubai airport', 'Air', kg, unit ? kg : '', unit, 'Air freight', amount, 'INR']];
const excel = (min: string) => [['Carrier', 'Origin', 'Destination', 'Mode', 'Per', 'Rate', 'Currency', 'Min charge'], ['Test Air', 'Mumbai airport', 'Dubai airport', 'Air', 'kg', '40', 'INR', min]];
const flown = async (...text: string[]) => ({ ...(await sheet('air.pdf', 'Carrier: Test Air', 'Valid from 1 April 2026 to 31 March 2027.', 'Air freight from Mumbai airport to Dubai airport is INR 40 per kg.', ...text)), others: 'none' as const });
const claims = (r: ProspectReport) => r.findings.map((f) => `${f.kind} ${f.expected} ${f.recoverable}`).join('; ');
const byExcel = (min: string, ...bill: [string, string?, string?]) => auditProspect(guessProspect({ invoices: air(...bill), rates: excel(min) }, true), now);
const stated = await flown('Minimum freight charge is INR 6,000 per shipment.');
const byPdf = (x: PdfAgreement, ...bill: [string, string?, string?]) => auditProspect({ ...guessProspect({ invoices: air(...bill), rates: excel('') }, true), rates: table([x]).items }, now);
ok('a minimum in a sentence is read for the freight it is about', stated.rows[0].cells.min === 'INR 6,000' && !stated.head.min && canConfirmRates([stated]), JSON.stringify([stated.rows, stated.head, problems(stated)]));
for (const [how, run] of [['Excel', (...x: [string, string?, string?]) => byExcel('6,000', ...x)], ['PDF', (...x: [string, string?, string?]) => byPdf(stated, ...x)]] as const) {
  ok(`${how}: a shipment billed at the minimum gives no finding`, claims(run('6000')) === '' && !run('6000').unchecked.length, claims(run('6000')));
  ok(`${how}: nor does its unit rate times its weight`, claims(run('6000', '100', '40')) === '', claims(run('6000', '100', '40')));
  ok(`${how}: one billed above the minimum gives a finding for the part above`, claims(run('7000')) === 'rate 6000 1000', claims(run('7000')));
  ok(`${how}: a shipment over the minimum by its weight is held to its rate`, claims(run('9000', '200')) === 'rate 8000 1000', claims(run('9000', '200')));
}
ok('with no minimum the same line is a finding for all of the difference', claims(byExcel('', '6000')) === 'rate 4000 2000', claims(byExcel('', '6000')));
const unread = await flown('Minimum chargeable weight 150 kg.');
const held = (r: ProspectReport) => !r.findings.length && r.unchecked.length === 1 && r.unchecked[0].reason === MINIMUM_UNKNOWN && r.unchecked[0].amount === 6000 && r.unchecked[0].expected === 4000 && r.recoverableInr === 0 && r.lineErrors.n === 0;
ok('an unread minimum is listed as not checked, with what was billed and what the rate comes to', unread.head.min === 'unknown' && held(byPdf(unread, '6000')) && held(byExcel('unknown', '6000')), JSON.stringify([unread.head, byPdf(unread, '6000').unchecked, byExcel('unknown', '6000').unchecked]));
ok('nor is anything claimed from its unit rate', !byExcel('unknown', '6000', '100', '40').findings.length);
const offTotal = air('6000').map((r, i) => [...r, i ? '6500' : 'Invoice Total']);
for (const min of ['unknown', '6,000']) {
  const gap = auditProspect(guessProspect({ invoices: offTotal, rates: excel(min) }, true), now).findings;
  ok(`a minimum of ${min} does not excuse a total its lines do not come to (#1423)`, gap.length === 1 && gap[0].charge === 'Invoice total' && gap[0].recoverable === 500, JSON.stringify(gap));
}
ok('a line at its rate is checked all the same', !byExcel('unknown', '4000').unchecked.length && byExcel('unknown', '4000').lineErrors.n === 1);
ok('clearing it is not saying there is none', !canConfirmRates([{ ...unread, head: { ...unread.head, min: undefined } }]) && canConfirmRates([{ ...unread, head: { ...unread.head, min: '0' } }]));
for (const s of ['Rates are subject to a minimum per air waybill.', 'Min. charge INR 900.', 'Shipments are billed at not less than 45 kg.']) ok(`"${s}" leaves the minimum unknown`, (await flown(s)).head.min === 'unknown', JSON.stringify((await flown(s)).head));
ok('a minimum volume or notice is not a minimum charge', !(await flown('The minimum annual volume is 50 tonnes and the minimum notice is 30 days.')).head.min);

// ---- rates in steps ----
const breaks = { ...made['air-tariff.pdf'], others: 'none' as const };
const heavy = air('99999', '20').map((r, i) => (i ? r.map((c) => (c === 'Test Air' ? 'Meridian Air Cargo' : c === '05-Jun-2026' ? '05-Dec-2026' : c)) : r));
const stepped = auditProspect({ ...guessProspect({ invoices: heavy, rates: excel('') }, true), rates: table([breaks]).items }, now);
ok('freight by weight break is not checked, however much is billed', canConfirmRates([breaks]) && !stepped.findings.length && stepped.unchecked.length === 1 && /weight breaks/.test(stepped.unchecked[0].reason), JSON.stringify([stepped.findings, stepped.unchecked]));
const twoRates = auditProspect(guessProspect({ invoices: air('6000'), rates: [...excel(''), excel('')[1].map((c) => (c === '40' ? '35' : c))] }, true), now);
ok('nor is freight with two rates for one lane in Excel', !twoRates.findings.length && twoRates.unchecked.length === 1, JSON.stringify(twoRates.findings));
const sea = pack.shipments;
const noDem = pack.rates.filter((r) => r[4] !== 'Demurrage');
const demSteps = [...noDem, ...pack.rates.filter((r) => r[4] === 'Demurrage').map((r) => r.map((c, i) => (i === 5 ? 'clause' : i === 7 ? '' : c)))];
const steps = auditProspect(guessProspect({ invoices: pack.invoices, rates: demSteps, shipments: sea }, true), now);
ok('demurrage in steps is never recoverable, even with the port dates', viaExcel.findings.some((f) => /Demurrage/.test(f.charge) && f.kind === 'time') && !steps.findings.some((f) => /Demurrage/.test(f.charge) && f.kind !== 'duplicate') && steps.unchecked.some((u) => /Demurrage/.test(u.charge)), JSON.stringify(steps.findings.filter((f) => /Demurrage/.test(f.charge)).slice(0, 2)));

// ---- a charge priced by equipment: the same from a PDF and from Excel ----
const sized: string[][] = [['Carrier', 'Origin', 'Destination', 'Charge', 'Per', 'Equipment', 'Rate', 'Currency'], ['Test Roadways', 'Pune', 'Chennai port', '', 'trip', '32 ft MXL', '40000', 'INR'], ['Test Roadways', 'Pune', 'Chennai port', 'Loading', 'trip', '20 ft SXL', '600', 'INR'], ['Test Roadways', 'Pune', 'Chennai port', 'Loading', 'trip', '32 ft MXL', '900', 'INR']];
const big = auditProspect(guessProspect({ invoices: bill('Loading charges', '900'), rates: sized }, true), now);
ok('loading billed at the big truck’s own price is no finding because the small truck’s row comes first', !big.findings.length && !big.unchecked.length, JSON.stringify([big.findings, big.unchecked]));
const bigOver = auditProspect(guessProspect({ invoices: bill('Loading charges', '1500'), rates: sized }, true), now);
ok('and billed above it, it is held to the big truck’s price (#1628)', bigOver.findings.length === 1 && bigOver.findings[0].recoverable === 600, JSON.stringify(bigOver.findings));

// ---- dates ----
const peak = { ...(await said('Fuel surcharge INR 2,000 per trip valid from 1 July 2026 to 30 September 2026.')), others: 'none' as const };
const spans = table([peak]).items.map((r) => `${r.code} ${[r.validFrom, r.validTo].map((t) => new Date(t! + 5.5 * 3600_000).toISOString().slice(0, 10)).join(' ')}`).sort();
ok('a charge for part of the year cuts the freight into the periods before, in and after it', spans.join('; ') === 'BASE 2026-04-01 2026-06-30; BASE 2026-07-01 2026-09-30; BASE 2026-10-01 2027-03-31; FUEL 2026-07-01 2026-09-30' && canConfirmRates([peak]), spans.join('; '));
const undated = await sheet('undated.pdf', 'Carrier: Test Roadways', rate, 'No other charges are payable.');
ok('an agreement with no dates says so, and takes a person’s word that it has none', problems(undated).head.length === 1 && /No start or end date/.test(problems(undated).head[0]) && !canConfirmRates([undated]) && canConfirmRates([{ ...undated, noDates: true }]), JSON.stringify(problems(undated)));
const numeric = await sheet('numeric.pdf', 'Carrier: Test Roadways', 'Valid from 05/06/2026 to 04/06/2027.', rate);
ok('a date that could be read two ways says which way it was read', numeric.hints.some((x) => /05\/06\/2026 is read with the day first/.test(x)));

// ---- not said, so asked ----
const bare = await sheet('bare.pdf', 'Rates valid from 1 April 2026 to 31 March 2027', [[40, 'From'], [140, 'To'], [240, 'Rate']], [[40, 'Pune'], [140, 'Mundra'], [240, '31,000']], [[40, 'Pune'], [140, 'Hosur'], [240, '42,000']]);
ok('the carrier, currency and unit are asked for when the page has none', bare.rows.length === 2 && ['carrier', 'currency', 'charged per'].every((w) => problems(bare).head.some((x) => x.includes(w))) && !bare.head.currency, JSON.stringify([bare.head, problems(bare)]));
const dated = await sheet('dated.pdf', 'Carrier: Test Roadways', [[40, 'Lane'], [200, 'From'], [300, 'To'], [400, 'Rate per trip (INR)']], [[40, 'Pune - Mundra'], [200, '01-Apr-2026'], [300, '30-Sep-2026'], [400, '31,000']], [[40, 'Pune - Mundra'], [200, '01-Oct-2026'], [300, '31-Mar-2027'], [400, '33,000']]);
ok('From and To over dates are read as dates, and over places as places', table([dated]).items.map((r) => `${r.origin} ${r.destination} ${r.rate} ${new Date(r.validFrom! + 5.5 * 3600_000).toISOString().slice(0, 10)}`).join('; ') === 'Pune Mundra 31000 2026-04-01; Pune Mundra 33000 2026-10-01' && bare.rows[0].cells.destination === 'Mundra', JSON.stringify(dated.rows));
const odd = { ...bare, head: { ...bare.head, carrier: 'Test Roadways', currency: 'INR' }, rows: bare.rows.map((r) => ({ ...r, cells: { ...r.cells, per: 'charged per bag' } })) };
ok('a unit typed on the rows that the audit does not know is put right on each row, not once for the agreement', !problems(odd).head.some((x) => /not a unit/.test(x)) && odd.rows.every((r) => problems(odd).rows[r.id]?.some((x) => /^"charged per bag" is not a unit/.test(x))), JSON.stringify(problems(odd)));
const teu = await sheet('teu.pdf', 'Carrier: Test Lines', 'Valid from 1 April 2026 to 31 March 2027.', 'Freight from Mundra to Singapore is USD 300 per TEU.');
ok('a price per TEU is not taken as a price per container', !teu.rows[0]?.cells.per && /two/.test(teu.rows[0]?.unsure ?? ''), JSON.stringify(teu.rows));
const twice = { ...(await sheet('twice.pdf', 'Carrier: Test Roadways', 'Valid from 1 April 2026 to 31 March 2027.', rate, rate.replace('40,000', '41,000'))), others: 'none' as const };
ok('two prices for one lane are not chosen between', !canConfirmRates([twice]) && canConfirmRates([{ ...twice, rows: twice.rows.map((r, i) => ({ ...r, use: !i })) }]), JSON.stringify(problems(twice)));

// ---- a person's changes ----
const cut = answered.map((x, i) => (i ? x : { ...x, rows: x.rows.map((r, n) => ({ ...r, use: n > 0 })) }));
ok('a row with no tick is not in the rows the audit gets', table(cut).items.length === table(answered).items.length - 1);
const added = { ...undated, noDates: true, rows: [...undated.rows, { ...blankRate(undated), cells: { charge: 'Toll', rate: '500', currency: 'INR', per: 'trip' } }] };
ok('a charge a person adds is a row like the others, on every lane', table([added]).items.some((r) => r.code === 'TOLL' && r.origin === 'Pune' && r.rate === 500) && canConfirmRates([added]));

// ---- refused, with a reason ----
const letter = await sheet('letter.pdf', 'Sea Star Lines', 'Dear customer, thank you for your message.', 'Call us with any question.');
ok('a PDF with no rates is refused with a reason', letter.refused === NOT_A_RATE_SHEET && !canConfirmRates([letter]), JSON.stringify(letter));
ok('an invoice is refused and sent to its own box', (await read('invoice.pdf', samplePdfInvoices(now)[0].bytes)).refused === IS_AN_INVOICE);
const scan = (conf: number): PlacedPage[] => [{ page: 1, via: 'ocr', items: ['Freight', 'Pune', 'Hosur', '1,700.00'].map((s, i) => ({ s, x: 40 + i * 60, y: 90, w: 50, h: 9, conf })) }];
ok('a scan too poor to read says so', readRatesPdf('blur.pdf', scan(0.3)).refused === POOR_SCAN.replace('charges', 'rates'));
const good = readRatesPdf('scan.pdf', (await placedPages(sampleRatePdfs(now)[3].bytes)).map((p) => ({ ...p, via: 'ocr' as const, items: p.items.map((x) => ({ ...x, conf: /19,800/.test(x.s) ? 0.5 : 0.93 })) })));
const seen = { ...good, others: 'none' as const };
const lost = { ...seen, rows: seen.rows.slice(1) };
ok('a scan is held until its rates are counted', problems(seen).count === 'asked' && !canConfirmRates([seen]) && canConfirmRates([{ ...seen, counted: '2' }]));
ok('a scan with a missing row is held', problems({ ...lost, counted: '2' }).count === 'differs' && !canConfirmRates([{ ...lost, counted: '2' }]));
ok('until a person says the numbers are meant to differ, and again when they change', canConfirmRates([{ ...lost, counted: '2', differs: '2/1' }]) && !canConfirmRates([{ ...lost, counted: '3', differs: '2/1' }]) && !canConfirmRates([{ ...lost, rows: [], counted: '2', differs: '2/1' }]));
ok('a file that is not a scan is not counted', !problems(samples[0]).count);
ok('a readable scan is read, says it is one, and marks the row it was unsure of', good.rows.length === 2 && good.notes.some((x) => /scan/.test(x)) && good.rows.filter((r) => /hard to read/.test(r.unsure ?? '')).length === 1, JSON.stringify(good));
const again = addRatePdfs([samples[0]], [{ ...samples[0], id: 'x', name: 'copy.pdf' }]);
ok('a second copy of one agreement is used once, and says so', again.length === 2 && !again[1].rows.length && /same document as sample-ocean/.test(again[1].refused ?? ''));
done();
