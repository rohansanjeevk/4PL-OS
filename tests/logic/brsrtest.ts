// Transport emissions export for a listed customer's value chain questionnaire (#502): an Indian financial year,
// one client or the whole book, the same totals as the emissions screen, every figure with its range and method.
import { ok, done } from './_ok';
import { brsrAnswers, brsrPack, brsrSheets, fyBounds, fyLabel, fyOf } from '../../src/kernel/brsr';
import { clientReport } from '../../src/kernel/carbonreport';
import { emissions } from '../../src/kernel/carbon';
import { INTERNAL_WORDS, exportColumns } from '../../src/kernel/sheets';
import type { ShipmentState } from '../../src/kernel/types';

const D = 864e5;
let n = 0;
const leg = (seq: number, party: string, mode: string, from: string, to: string, start: number, days: number) => ({ seq, partyId: party, mode, from, to, details: {}, milestones: [{ code: 'A', plannedAt: start, act: start }, { code: 'B', plannedAt: start + days * D, act: start + days * D }] });
const ship = (client: string, deliveredAt: number, legs: ReturnType<typeof leg>[], weightKg = 6000) =>
  ({ id: `S${++n}`, plan: { clientId: client, weightKg, ref: `R${n}` }, actualDelivery: deliveredAt, legs, modes: [...new Set(legs.map((l) => l.mode))], mitigations: [] }) as unknown as ShipmentState;
const oceanEu = (client: string, at: number) => ship(client, at, [leg(1, 'MAEU', 'ocean', 'INNSA', 'NLRTM', at - 24 * D, 22), leg(2, 'DLV', 'road', 'NLRTM', 'DUS', at - 2 * D, 1)]);
const airEu = (client: string, at: number) => ship(client, at, [leg(1, 'LH', 'air', 'MAA', 'FRA', at - 3 * D, 1), leg(2, 'DLV', 'road', 'FRA', 'DUS', at - D, 0.5)]);

// 1. the financial year: 1 April to 31 March, India time
const { from, to } = fyBounds(2025);
ok('FY 2025-26 starts at midnight on 1 April 2025 in India', from === Date.UTC(2025, 2, 31, 18, 30));
ok('and ends at midnight on 1 April 2026', to === Date.UTC(2026, 2, 31, 18, 30));
ok('the label reads FY 2025-26', fyLabel(2025) === 'FY 2025-26' && fyLabel(2099) === 'FY 2099-00');
ok('a moment just after midnight on 1 April in India falls in the new year', fyOf(Date.UTC(2026, 2, 31, 18, 31)) === 2026 && fyOf(Date.UTC(2026, 2, 31, 18, 29)) === 2025);
ok('December falls in the year that started in April', fyOf(Date.UTC(2026, 11, 20)) === 2026);

// 2. a year of shipments, with some either side of the year
const ships: ShipmentState[] = [];
for (let i = 0; i < 12; i++) ships.push(airEu('AUR', from + (10 + i * 25) * D));
for (let i = 0; i < 6; i++) ships.push(oceanEu('AUR', from + (20 + i * 50) * D));
for (let i = 0; i < 8; i++) ships.push(oceanEu('NWA', from + (5 + i * 40) * D));
ships.push(airEu('AUR', from - 3600e3), airEu('AUR', to), oceanEu('NWA', to + D));

const p = brsrPack(ships, 'AUR', 2025);
ok('only the client\'s shipments delivered in the year count', p.report.shipments === 18, String(p.report.shipments));
const screen = clientReport(ships, 'AUR', from, to);
ok('the totals are the emissions report\'s own', p.report.total.kg === screen.total.kg && p.report.tkm === screen.tkm && p.report.intensity.kg === screen.intensity.kg);
const em = emissions(ships, { from, to, client: 'AUR' });
ok('and agree with the emissions screen within rounding', Math.abs(p.report.total.kg - (em.estimatedKg + em.measuredKg)) <= 2, `${p.report.total.kg} vs ${(em.estimatedKg + em.measuredKg)}`);
ok('modes add up to the total', Math.abs(p.report.byMode.reduce((a, m) => a + m.total.kg, 0) - p.report.total.kg) <= p.report.byMode.length);

const book = brsrPack(ships, '', 2025);
ok('the whole book takes every client\'s shipments in the year', book.report.shipments === 26 && book.scopeName === 'All freight in the book', String(book.report.shipments));
const nwa = brsrPack(ships, 'NWA', 2025);
ok('and its total is the sum of the clients\' totals', Math.abs(book.report.total.kg - p.report.total.kg - nwa.report.total.kg) <= 2);

// 3. data quality
const share = p.quality.reduce((a, q) => a + q.share, 0);
ok('the data quality shares cover all tonne-km', Math.abs(share - 1) < 1e-9 && Math.abs(p.quality.reduce((a, q) => a + q.tkm, 0) - p.report.tkm) <= 3, `${share}`);
ok('with no carrier figures or GLEC defaults entered, everything rests on placeholders, and the pack says so', p.placeholders && p.quality.find((q) => q.kind === 'placeholder')!.share === 1);

// 4. the answers
const a = brsrAnswers(p);
const ans = (q: string) => a.find((x) => x.question === q)?.answer ?? '';
ok('the period is stated as the financial year', ans('Reporting period') === 'FY 2025-26: 1 Apr 2025 to 31 Mar 2026', ans('Reporting period'));
ok('the total carries its range', /likely .* to .* t\)/.test(ans('Greenhouse gas emissions from transport')));
ok('the intensity carries its range', /likely .* to .* g\)/.test(ans('Emissions intensity')));
ok('each mode carries its range', a.filter((x) => x.question.startsWith('Of which')).length === p.report.byMode.length && a.filter((x) => x.question.startsWith('Of which')).every((x) => /likely/.test(x.answer)));
ok('the method names ISO 14083 and GLEC', /ISO 14083/.test(ans('Method')) && /GLEC/.test(ans('Method')));
ok('the data quality says placeholders are simulated', /placeholder factor \(simulated/.test(ans('Data quality')));
ok('it says the figures are not assured', /Not assured/.test(ans('Assurance')));
const empty = brsrAnswers(brsrPack(ships, 'AUR', 2030));
ok('a year with no deliveries says so plainly', /No shipments/.test(empty.find((x) => x.question === 'Greenhouse gas emissions from transport')!.answer));

// 5. the workbook
const sheets = brsrSheets(p, true);
ok('four sheets: the answers, by mode, by lane and data quality', sheets.map((s) => s.title).join('|') === 'Transport emissions FY 2025-26|By mode|By lane|Data quality');
ok('the workbook is for a customer and marked simulated', sheets.every((s) => s.audience === 'client' && s.simulated));
ok('no column is about money', sheets.every((s) => exportColumns(s).every((c) => !INTERNAL_WORDS.test(c.key) && !INTERNAL_WORDS.test(c.label))));
ok('no answer mentions money', a.every((x) => !/cost|margin|revenue|INR|₹/i.test(x.answer)));
const byMode = sheets[1].rows;
ok('the mode sheet\'s estimated tonnes add up to the pack\'s estimated part, with no total beside them', Math.abs(byMode.reduce((s, r) => s + (r.estimated as number), 0) - p.report.estimated.kg / 1000) < 0.05 && byMode.every((r) => !('total' in r)));
ok('the note warns that placeholder figures are not fit to report', /not fit to report/.test(sheets[0].note ?? ''));
ok('no carrier is named in any sheet', !JSON.stringify(sheets).match(/Maersk|Lufthansa|MAEU|"LH"/));

done();
