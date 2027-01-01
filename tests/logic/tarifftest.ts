// The customs tariff at eight digits (#460): the schedule read from its sheet, stored as events and projected; lookup at
// 8, 6, 4 digits and the chapter with the level said; the duty formula against the worked example; exemptions only
// when claimed; the tariff's date in the rate's label; sample schedules ignored in Live; landed cost using it.
import { ok, done } from './_ok';
import { dutyTable, exemptionsFor, lookupTariff, projectTariff, sampleTariffRows, tariffBatches, tariffTable, WORKED_EXAMPLE, LINES_PER_EVENT, type TariffLine } from '../../src/kernel/tariff';
import { dutyOn, landedCost } from '../../src/kernel/landed';
import { guessMapping, toRecords } from '../../src/kernel/sheets';
import { sources } from '../../src/kernel/sources';
import { roleFor } from '../../src/kernel/roles';
import { readDocByRules, sameHs, type Doc } from '../../src/kernel/docs';
import { readRate, readTariff, scheduleDate } from '../../src/kernel/sheetreads';

const E = (x: object[]) => x as { type: string; recordedAt?: number }[];

// the worked example
const w = WORKED_EXAMPLE;
const d = dutyOn(w.assessableInr, w);
ok('worked example: basic duty 10% of ₹1,00,000 is ₹10,000', Math.abs(d.bcdInr - w.bcdInr) < 1e-9);
ok('worked example: the surcharge is 10% of the basic duty, ₹1,000', Math.abs(d.swsInr - w.swsInr) < 1e-9);
ok('worked example: IGST 18% of ₹1,11,000 is ₹19,980', Math.abs(d.igstInr - w.igstInr) < 1e-9);
ok('worked example: ₹30,980 in all', Math.abs(d.totalInr - w.totalInr) < 1e-9);

// reading rates
ok('rates as the schedule writes them', readRate('10%') === 0.1 && readRate('7.5') === 0.075 && readRate('Free') === 0 && readRate('') === undefined && readRate('abc') === null);
ok('a specific duty is recognised, not guessed', readRate('Rs. 500 per kg') === 'specific' && readRate('₹20/kg') === 'specific');

// the sample sheet
const rows = sampleTariffRows();
const map = guessMapping(toRecords(rows).headers, 'tariff');
ok('the columns are guessed from the headers', map.code === 'Tariff item' && map.bcd === 'Basic duty' && map.igst === 'IGST' && map.swsApplies === 'SWS applies' && map.sws === 'SWS %', JSON.stringify(map));
const r = readTariff(rows, map);
ok('heading rows with no rate are skipped without a problem', r.headings === 2);
ok('the specific duty row is refused with its reason', r.errors.length === 1 && /specific duty/.test(r.errors[0].msg), JSON.stringify(r.errors));
ok('eight-digit lines and the heading with its own rate are read', r.lines.length === 10 && r.lines.some((l) => l.code === '848180') && r.lines.some((l) => l.code === '84713010'));
const pc = r.lines.find((l) => l.code === '84713010')!;
ok('Free is 0 and "no" switches the surcharge off', pc.bcd === 0 && pc.sws === 0 && pc.igst === 0.18);
ok('the surcharge is 10% of the basic duty by default', r.lines.find((l) => l.code === '84181010')!.sws === 0.1);
const dup = readTariff([['Tariff item', 'Basic duty', 'IGST'], ['84181010', '10', '18'], ['8418.10.10', '12', '18']], guessMapping(['Tariff item', 'Basic duty', 'IGST'], 'tariff'));
ok('a second row for the same item is refused', dup.lines.length === 1 && /second row/.test(dup.errors[0]?.msg ?? ''));
ok('a missing required column is named', /Missing columns/.test(readTariff(rows, { ...map, igst: '' }).errors[0].msg));

// events and projection
const asOf = scheduleDate('2026-02-01')!;
ok('the schedule date is midnight in India', new Date(asOf).toISOString() === '2026-01-31T18:30:00.000Z');
let t0 = 1_000;
const evs = (lines: TariffLine[], meta: { asOf: number; source: string; sample?: boolean }) => tariffBatches(lines, { ...meta, via: 'test' }).map((b) => ({ ...b.event, recordedAt: t0++ }));
const real = evs(r.lines, { asOf, source: 'Test schedule' });
const book = projectTariff(real, { live: true });
ok('one complete schedule is in use with its date and source', book.current?.asOf === asOf && book.current.source === 'Test schedule' && book.current.lines.size === 10);
const big = Array.from({ length: LINES_PER_EVENT * 2 + 5 }, (_, i) => ({ code: String(10000000 + i), bcd: 0.1, igst: 0.18, sws: 0.1 }));
const parts = evs(big, { asOf: asOf + 1, source: 'Big' });
ok('a large schedule is split into documents of at most 800 lines', parts.length === 3 && parts.every((p) => p.lines.length <= LINES_PER_EVENT));
ok('a schedule counts only once every part is in', projectTariff([...real, parts[0], parts[1]], { live: true }).current?.source === 'Test schedule' && projectTariff([...real, ...parts], { live: true }).current?.source === 'Big');
const older = evs(r.lines.slice(0, 3), { asOf: asOf - 86_400_000 * 365, source: 'Last year' });
ok('the newest schedule by its own date is used, whatever the order imported', projectTariff([...real, ...older], { live: true }).current?.source === 'Test schedule');
const sample = evs(r.lines, { asOf, source: 'Sample', sample: true });
ok('a sample schedule is ignored in Live and used in the sandbox', projectTariff(sample, { live: true }).current === null && projectTariff(sample, { live: false }).current?.sample === true);

// lookup
const T = book.current!;
const h8 = lookupTariff(T, '8418.10.10');
ok('an eight-digit code uses its own line and says so', h8?.level === 8 && h8.line.bcd === 0.2 && h8.code === '84181010');
const h6own = lookupTariff(T, '84818099');
ok('a code not in the table falls back to a heading row with its own rate, at 6 digits', h6own?.level === 6 && h6own.code === '848180' && h6own.line.bcd === 0.075);
const h6 = lookupTariff(T, '84181099');
ok('below 8 digits with differing lines, the highest is used and the screen is told', h6?.level === 6 && h6.line.bcd === 0.2 && /differ; the highest/.test(h6.note ?? ''));
const h6same = lookupTariff(T, '847130');
ok('a six-digit code from an invoice uses the lines under it', h6same?.level === 6);
const h4 = lookupTariff(T, '84189900');
ok('then the heading at 4 digits', h4?.level === 4 && h4.code === '8418');
ok('a code beside the only line of a subheading uses it at 6 digits', lookupTariff(T, '30049011')?.level === 6);
ok('a heading with one line under it, at 4 digits', lookupTariff(T, '30041000')?.level === 4);
ok('a chapter with nothing in the schedule has no rate', lookupTariff(T, '01012100') === null);
const ch = lookupTariff(T, '61099000');
ok('a code under a chapter with one line falls back to 4 digits', ch?.level === 4 && ch.line.bcd === 0.2);
ok('the chapter level is used when nothing narrower matches', lookupTariff(T, '61051000')?.level === 2);

// the table: label carries the tariff's date and the level; exemptions only when claimed
const ex = { id: 'n50#1', notification: '50/2017-Customs', slNo: '1', codes: ['8418'], bcd: 0.05, swsApplies: false, condition: 'for hospitals' };
const withEx = projectTariff(E([...real, { type: 'TARIFF_EXEMPTION_SET', exemption: ex, recordedAt: t0++ }]), { live: true });
const table = tariffTable(withEx.current!, withEx);
const rate = table.rate('84181010', 'IN')!;
ok("the rate's label names the code, the level and the tariff's date", /8418\.10\.10 at 8 digits/.test(rate.label) && /tariff dated 1 Feb 2026/.test(rate.label) && rate.asOf === asOf, rate.label);
ok('the table says it is not simulated and gives its date', !table.simulated && table.asOf === asOf && /Customs tariff dated 1 Feb 2026/.test(table.label));
ok('imports into other countries get nothing from the Indian tariff', table.rate('84181010', 'NL') === null);
ok('an exemption on file is offered for a code it covers', exemptionsFor(withEx, '84181010', Date.now()).length === 1 && exemptionsFor(withEx, '84713010', Date.now()).length === 0);
ok('an exemption is not applied unless claimed', rate.bcd === 0.2 && !rate.exemption);
const claimed = table.rate('84181010', 'IN', { ids: ['n50#1'], at: Date.now() })!;
ok('a claimed exemption sets the basic duty, drops the surcharge and keeps the normal rate to show', claimed.bcd === 0.05 && claimed.sws === 0 && claimed.igst === 0.18 && claimed.exemption?.normal.bcd === 0.2 && /50\/2017-Customs/.test(claimed.label));
const dated = { ...ex, id: 'n9', to: Date.parse('2025-03-31T23:59:59+05:30') };
const withDated = projectTariff(E([...real, { type: 'TARIFF_EXEMPTION_SET', exemption: dated, recordedAt: t0++ }]), { live: true });
ok('an exemption out of its dates is not applied even when claimed', tariffTable(withDated.current!, withDated).rate('84181010', 'IN', { ids: ['n9'], at: Date.parse('2026-06-01') })!.bcd === 0.2);
const claims = projectTariff(E([{ type: 'DUTY_EXEMPTION_CLAIMED', shipment: 'S1', exemptionId: 'n50#1', claimed: true, recordedAt: 1 }, { type: 'DUTY_EXEMPTION_CLAIMED', shipment: 'S1', exemptionId: 'n50#1', claimed: false, recordedAt: 2 }, { type: 'DUTY_EXEMPTION_CLAIMED', shipment: 'S2', exemptionId: 'n50#1', claimed: true, recordedAt: 3 }]), { live: true }).claims;
ok('claims are projected per shipment, latest wins', !claims.get('S1')?.has('n50#1') && claims.get('S2')?.has('n50#1') === true);
ok('a bad exemption is not projected', projectTariff(E([{ type: 'TARIFF_EXEMPTION_SET', exemption: { ...ex, codes: ['84'] }, recordedAt: 1 }]), { live: true }).exemptions.size === 0);

// landed cost on the imported tariff
const doc = (fields: Doc['fields']): Doc => ({ id: 'inv', name: 'inv', kind: 'INVOICE', sha256: '', by: 'rules', fields, excerpt: '' });
const s: any = { plan: { origin: 'CNSHA', destination: 'INNSA', clientId: 'x', weightKg: 1000, pieces: 1, incoterm: 'FOB', refs: {} }, legs: [{ seq: 1, from: 'CNSHA', to: 'INNSA', mode: 'ocean' }] };
const goods = { value: 'INR 98887.51', evidence: '' }; // + 1.125% insurance + freight 0 ≈ ₹1,00,000
const l8 = landedCost(s, [doc({ value: goods, hsCodes: { value: '84181010', evidence: '' } })], () => 0, table, { live: true });
ok('a live shipment with an eight-digit code uses that rate and says so', l8.rate?.level === 8 && l8.rate.bcd === 0.2 && l8.dutiesInr != null && !l8.notes.some((n) => /not in the tariff at eight digits/.test(n)));
ok('its duties follow the formula on the assessable value', Math.abs(l8.dutiesInr! - dutyOn(l8.assessableInr!, l8.rate!).totalInr) < 1e-6);
const l4 = landedCost(s, [doc({ value: goods, hsCodes: { value: '84189900', evidence: '' } })], () => 0, table, { live: true });
ok('a code not in the table falls back with the level shown', l4.rate?.level === 4 && l4.notes.some((n) => /rate at 4 digits is used/.test(n)));
const lx = landedCost(s, [doc({ value: goods, hsCodes: { value: '84181010', evidence: '' } })], () => 0, table, { live: true, claims: ['n50#1'], at: Date.now() });
ok('landed cost applies an exemption the shipment claims', lx.rate?.exemption?.notification === '50/2017-Customs' && lx.bcdInr! < l8.bcdInr! && lx.swsInr === 0);

// the seam
ok('without an imported tariff the sample table stands', dutyTable({ events: [], live: false }) === sources.duty);
ok('with one, the imported tariff is used', dutyTable({ events: real as any, live: true }).id.startsWith('tariff:'));
ok('importing the tariff and adding exemptions need an admin; claiming one a contributor', roleFor('TARIFF_IMPORTED') === 'admin' && roleFor('TARIFF_EXEMPTION_SET') === 'admin' && roleFor('DUTY_EXEMPTION_CLAIMED') === 'contributor');

// documents keep eight digits; codes at 6 and 8 digits agree across documents
ok('the rule reader keeps the eight-digit code', readDocByRules('BILL OF ENTRY\nHS code 8418.10.10\nAssessable value: INR 100000').fields.hsCodes?.value === '84181010');
ok('an invoice at 6 digits and a bill of entry at 8 agree; different codes do not', sameHs('841810', '84181010') && !sameHs('841810', '84182100'));
done();
