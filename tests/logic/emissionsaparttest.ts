// Measured and estimated tonnes are never added (#1150, rule 10): with one carrier figure entered, every screen, report
// and export that reads emissions gives the two parts, and none gives their sum. BRSR's one total is the exception its
// form asks for, with the parts beside it.
import { ok, done } from './_ok';
import { brsrAnswers, brsrPack, brsrSheets, fyOf } from '../../src/kernel/brsr';
import { chainKg, emissions, fmtKg, partsText, shipmentCo2 } from '../../src/kernel/carbon';
import { applyFactors } from '../../src/kernel/carbonfactors';
import { clientReport } from '../../src/kernel/carbonreport';
import { trackingView, weekly, weeklyByRules } from '../../src/kernel/client';
import { quarterReview } from '../../src/kernel/clientcontract';
import { splitEmissions } from '../../src/kernel/decarbon';
import { MEASURE, buildRows } from '../../src/kernel/metrics';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const D = 864e5;
const now = Date.UTC(2026, 11, 22, 6);
let n = 0;
const leg = (seq: number, partyId: string, mode: string, from: string, to: string, start: number, days: number) => ({
  seq, partyId, mode, from, to, details: {}, status: 'done',
  milestones: [{ code: 'DEPARTED', locationId: from, plannedAt: start, act: start }, { code: 'ARRIVED', locationId: to, plannedAt: start + days * D, act: start + days * D }],
});
const ship = (at: number, legs: ReturnType<typeof leg>[], weightKg: number) =>
  ({ id: `S${++n}`, plan: { clientId: 'AUR', weightKg, ref: `R${n}`, refs: {}, legs, origin: legs[0].from, destination: legs[legs.length - 1].to }, createdAt: at - 40 * D, plannedEta: at, actualDelivery: at, driftH: 0, status: 'Delivered', legs, modes: [...new Set(legs.map((l) => l.mode))], mitigations: [] }) as unknown as ShipmentState;
// three deliveries in the week: air with a road leg, and road alone
const ships = [
  ship(now - 2 * D, [leg(1, 'LH', 'air', 'MAA', 'FRA', now - 6 * D, 1), leg(2, 'TCI', 'road', 'FRA', 'DUS', now - 4 * D, 1)], 9000),
  ship(now - 3 * D, [leg(1, 'TCI', 'road', 'BHW', 'GGN', now - 7 * D, 3)], 14000),
  ship(now - 4 * D, [leg(1, 'MAEU', 'ocean', 'INNSA', 'NLRTM', now - 30 * D, 22), leg(2, 'TCI', 'road', 'NLRTM', 'DUS', now - 6 * D, 1)], 18000),
];
const f = { from: now - 30 * D, to: now };
const row = { mode: 'road', partyId: 'TCI', source: 'carrier sheet', version: '1', month: '2026-11', grams: 480 };
applyFactors([{ id: 'e1', actor: 'u1', recordedAt: 1, occurredAt: 1, type: 'EMISSION_FACTOR_SET', row } as unknown as KernelEvent]);

const em = emissions(ships, f);
const sumKg = em.estimatedKg + em.measuredKg;
ok('the book has both kinds, big enough to tell apart', em.estimatedKg > 10_000 && em.measuredKg > 5_000 && fmtKg(sumKg) !== fmtKg(em.estimatedKg), partsText(em));
/** The sum in the ways a reader could print it. */
const forms = (kg: number) => [...new Set([fmtKg(kg), (kg / 1000).toFixed(1), (kg / 1000).toFixed(2), Math.round(kg).toLocaleString('en-IN')])];
const never = (what: string, text: string) => ok(`${what} shows both parts and never their sum`, !forms(sumKg).some((x) => new RegExp(`(^|[^\\d.,])${x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\d])`).test(text)) && /measured|carrier figures/i.test(text), text.slice(0, 500));

ok('the screen’s figures carry no combined tonnage', !('kg' in em) && [...em.byMode, ...em.byClient, ...em.byLane, ...em.byCarrier].every((x) => !('kg' in x)));
ok('the parts are the decarbonisation programme’s', Math.abs(splitEmissions(ships, 'AUR', f.from, f.to).measuredKg - em.measuredKg) <= 1 && Math.abs(splitEmissions(ships, 'AUR', f.from, f.to).estimatedKg - em.estimatedKg) <= 1);
const rep = clientReport(ships, 'AUR', f.from, f.to);
ok('the client report has each part with its own range, on every table', [rep, ...rep.byMode, ...rep.byLane, ...rep.byCarrier].every((x) => (['estimated', 'measured'] as const).every((k) => x[k].lo <= x[k].kg && x[k].kg <= x[k].hi)) && rep.measured.kg === em.measuredKg);
never('the weekly client email', weeklyByRules(weekly(ships, 'AUR', now, []), false).body);
const rows = buildRows({ from: f.from, to: f.to }, ships, [], () => ({ source: 'none', expected: [] }) as never, new Map(), new Map());
const q = { from: now - 80 * D, to: now + 9 * D, label: 'Q4', key: 'q' } as never;
never('the quarterly review', quarterReview({ clientId: 'AUR', q, now, rows, before: [], target: { value: 0.9, source: 'default' }, pen: [], credited: { draftInr: 0, approvedInr: 0 }, exceptions: [], refOf: (id) => id, simulated: false }));
ok('the catalogue has one measure for each part', Math.abs(MEASURE.co2.calc(rows).value! - em.estimatedKg) <= 1 && Math.abs(MEASURE.co2Measured.calc(rows).value! - em.measuredKg) <= 1);
ok('intensity is still the whole chain’s rate', Math.abs(MEASURE.intensity.calc(rows).value! - em.intensity) < 0.2 && Math.abs(em.intensity - (sumKg * 1000) / em.tkm) < 0.2);
ok('each shipment a client sees keeps its parts apart', trackingView(ships, 'AUR').every((r) => { const c = shipmentCo2(ships.find((s) => s.id === r.id)!); return r.co2Kg === c.estimatedKg && r.co2MeasuredKg === c.measuredKg && r.co2MeasuredKg > 0; }));

const pack = brsrPack(ships, 'AUR', fyOf(now));
const answers = brsrAnswers(pack);
const at = answers.findIndex((a) => a.question === 'Greenhouse gas emissions from transport');
ok('BRSR keeps the one total its form asks for', answers[at].answer.includes(((em.estimatedKg + em.measuredKg) / 1000).toLocaleString('en-IN', { maximumFractionDigits: 1 }).slice(0, 4)));
ok('with both parts in the next answer', /Estimated: .* Measured, /.test(answers[at + 1].answer), answers[at + 1].answer);
ok('and no combined tonnage by mode or by lane', brsrSheets(pack, false).filter((s) => /^By /.test(s.title)).every((s) => s.columns.every((c) => !/total/i.test(c.label)) && s.columns.some((c) => c.key === 'measured')));

applyFactors([]);
const plain = emissions(ships, f);
ok('with no carrier figure everything is estimated, as before', plain.measuredKg === 0 && partsText(plain) === `${fmtKg(chainKg(plain))} estimated` && MEASURE.co2Measured.calc(buildRows({ from: f.from, to: f.to }, ships, [], () => ({ source: 'none', expected: [] }) as never, new Map(), new Map())).value === null);
done();
