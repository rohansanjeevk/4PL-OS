// The carrier review pack (#498): one carrier and one quarter of the Indian financial year, from the log, with the
// scorecard's own figures, transit spread by lane, exceptions, claims, emissions with range, the carrier's own rates
// against market and should-cost, and agreed actions carried forward until ticked. No other carrier appears.
import { ok, done } from './_ok';
import { actionError, actionsFor, carrierReview, previousQuarter, projectCarrierActions, quarterBounds, quarterOf, reviewSheets, reviewSummary, type ReviewInput } from '../../src/kernel/carrierreview';
import { DEFAULT_WEIGHTS, scoreCarriers } from '../../src/kernel/carrierscore';
import { DEFAULT_MARKET, marketRef, marketSeries } from '../../src/kernel/market';
import { projectCostInputs } from '../../src/kernel/shouldcost';
import { OTHER_DEFINITIONS, legTransitDays } from '../../src/kernel/metrics';
import { PARTIES } from '../../src/kernel/ref';
import { roleFor } from '../../src/kernel/roles';
import { exportColumns, noteLines } from '../../src/kernel/sheets';
import type { ExceptionState, KernelEvent, ShipmentState } from '../../src/kernel/types';
import type { ClaimState } from '../../src/kernel/claims';
import type { CardState } from '../../src/kernel/audit';
import type { IndexEntry } from '../../src/kernel/spend';

const D = 864e5, H = 36e5, IST = 5.5 * H;

// 1. quarters of the financial year, India time
const q3 = quarterBounds(2026, 3);
ok('Q3 2026-27 runs from midnight on 1 October to midnight on 1 January, India time', q3.from === Date.UTC(2026, 9, 1) - IST && q3.to === Date.UTC(2027, 0, 1) - IST && q3.key === '2026-27 Q3' && /Oct to Dec/.test(q3.label));
const q4 = quarterBounds(2026, 4);
ok('Q4 is January to March of the next calendar year', q4.from === Date.UTC(2027, 0, 1) - IST && q4.to === Date.UTC(2027, 3, 1) - IST);
ok('the quarter of a moment follows the date in India', quarterOf(Date.UTC(2026, 11, 31, 18, 31)).key === '2026-27 Q4' && quarterOf(Date.UTC(2026, 11, 31, 18, 29)).key === '2026-27 Q3');
ok('the quarter before Q1 is Q4 of the year before', previousQuarter(quarterBounds(2026, 1)).key === '2025-26 Q4');

// 2. a quarter of legs for two road carriers on the same lane
let n = 0;
const leg = (party: string, start: number, days: number, lateH = 0) => ({ seq: 1, partyId: party, mode: 'road', from: 'BHW', to: 'GGN', details: {}, milestones: [{ code: 'PICKUP', plannedAt: start, act: start }, { code: 'DELIVERED', plannedAt: start + days * D, act: start + days * D + lateH * H }] });
const ship = (party: string, start: number, days: number, lateH = 0) => {
  const l = leg(party, start, days, lateH);
  return { id: `S${++n}`, plan: { clientId: 'AUR', weightKg: 9000, ref: `R${n}` }, actualDelivery: l.milestones[1].act, legs: [l], modes: ['road'], mitigations: [], events: [], lastEventAt: l.milestones[1].act } as unknown as ShipmentState;
};
const ships: ShipmentState[] = [];
for (let i = 0; i < 20; i++) ships.push(ship('DLV', q3.from + (2 + i * 4) * D, 3 + (i % 3) * 0.5, i % 5 === 0 ? 40 : 0));
for (let i = 0; i < 12; i++) ships.push(ship('TCI', q3.from + (3 + i * 6) * D, 4, 60));
ships.push(ship('DLV', q3.from - 10 * D, 3), ship('DLV', q3.to + D, 3)); // either side of the quarter

const exc = (sid: string, at: number, rule: string, state: ExceptionState['state']) => ({ id: `x${sid}${rule}`, shipmentId: sid, rule, title: rule === 'LATE' ? 'Late delivery' : 'No update', detail: '', severity: 'medium', legSeq: 1, openedAt: at, ackDueAt: at, resolveDueAt: at, state }) as unknown as ExceptionState;
const exceptions = [exc('S1', q3.from + 5 * D, 'LATE', 'resolved'), exc('S6', q3.from + 25 * D, 'LATE', 'open'), exc('S2', q3.from + 9 * D, 'SILENT', 'acknowledged'), exc('S21', q3.from + 20 * D, 'LATE', 'open'), exc('S22', q3.from + 30 * D, 'LATE', 'open')];
const claim = (party: string, sid: string, at: number, kind: string, status: string) => ({ id: `c${sid}`, shipmentId: sid, legSeq: 1, partyId: party, kind, amount: 1000, ccy: 'INR', description: '', from: 'manual', status, openedAt: at, openedBy: 'u', recoveredInr: 0, amountInr: 1000 }) as unknown as ClaimState;
const claims = [claim('DLV', 'S3', q3.from + 12 * D, 'damage', 'Open'), claim('DLV', 'S4', q3.from + 40 * D, 'delay', 'Settled'), claim('TCI', 'S21', q3.from + 30 * D, 'shortage', 'Open')];
const card = (party: string, rate: number) => ({ id: `rc:${party}`, version: 1, partyId: party, from: 'BHW', to: 'GGN', mode: 'road', basis: 'trip', ccy: 'INR', base: { '32 ft MXL (15 t)': rate }, charges: [], validFrom: q3.from - 100 * D, validTo: q3.to + 100 * D, publishedBy: 'u', publishedAt: 0, history: [] }) as unknown as CardState;
const cards = new Map([['rc:DLV', card('DLV', 64000)], ['rc:TCI', card('TCI', 71000)]]);
const fig = (): IndexEntry => {
  const e = { ref: '', source: 'Road index', indexLane: '', from: 'BHW', to: 'GGN', value: 60000, ccy: 'INR', unit: 'trip', truck: '32 ft MXL', asOf: q3.to - 10 * D } as IndexEntry;
  return { ...e, ref: marketRef(e) };
};
const series = marketSeries([{ ...fig(), by: 'a', at: 0 }], q3.to, DEFAULT_MARKET);
let t = 1;
const E = (x: Record<string, unknown>, at = t) => ({ id: `e${t}`, aggregateId: '_s', shipmentId: '_s', occurredAt: at, recordedAt: t++, source: 'manual', actor: 'ana', ...x }) as unknown as KernelEvent;
const costInputs = projectCostInputs([E({ type: 'DIESEL_PRICE_SET', prices: [{ weekStart: Date.UTC(2026, 11, 14) - IST, inrPerL: 90 }], source: 'Typed in' }), E({ type: 'TOLLS_SET', tolls: [{ from: 'BHW', to: 'GGN', truck: '32 ft MXL (15 t)', inrPerTrip: 9200, plazas: 18, checkedAt: q3.from }], via: 'Typed in' })]);

// agreed actions: one from the quarter before, open; one done before this quarter; one done in it; one agreed in it; one for the other carrier
const q2 = previousQuarter(q3);
const actionEvents = [
  E({ type: 'CARRIER_ACTION_SET', actionId: 'a1', partyId: 'DLV', text: 'Send estimates a day ahead on every leg', owner: 'carrier', quarter: q2.key }, q2.from + 10 * D),
  E({ type: 'CARRIER_ACTION_SET', actionId: 'a2', partyId: 'DLV', text: 'Fix the detention clause', owner: 'us', quarter: q2.key }, q2.from + 11 * D),
  E({ type: 'CARRIER_ACTION_DONE', actionId: 'a2', partyId: 'DLV', done: true }, q2.from + 40 * D),
  E({ type: 'CARRIER_ACTION_SET', actionId: 'a3', partyId: 'DLV', text: 'Share the driver roster', owner: 'carrier', quarter: q2.key }, q2.from + 12 * D),
  E({ type: 'CARRIER_ACTION_DONE', actionId: 'a3', partyId: 'DLV', done: true }, q3.from + 20 * D),
  E({ type: 'CARRIER_ACTION_SET', actionId: 'a4', partyId: 'DLV', text: 'Weekly call on late legs', owner: 'us', quarter: q3.key }, q3.from + 30 * D),
  E({ type: 'CARRIER_ACTION_SET', actionId: 'b1', partyId: 'TCI', text: 'TCI only action', owner: 'carrier', quarter: q2.key }, q2.from + 5 * D),
  E({ type: 'CARRIER_ACTION_DONE', actionId: 'b1', partyId: 'DLV', done: true }, q3.from), // the wrong carrier cannot tick it
];
const actions = projectCarrierActions(actionEvents);

const input: ReviewInput = { partyId: 'DLV', quarter: q3, ships, invoices: [], tenders: [], exceptions, claims, cards, market: { series, settings: DEFAULT_MARKET }, costInputs, actions };
const r = carrierReview(input);

ok('only the carrier\'s legs delivered in the quarter count', r.legs === 20, String(r.legs));
const sc = scoreCarriers({ ships, invoices: [], tenders: [], from: q3.from, to: q3.to, weights: DEFAULT_WEIGHTS }).find((s) => s.partyId === 'DLV')!;
ok('on time is the scorecard\'s own figure, with its range', r.onTime.value === sc.parts.onTime.value && r.onTime.lo != null && r.onTime.hi != null && r.onTime.k === 16 && r.onTime.n === 20, `${r.onTime.k}/${r.onTime.n}`);
const lane = r.lanes[0];
ok('transit by lane is the median with the 10th to 90th percentile', r.lanes.length === 1 && lane.legs === 20 && lane.p10 <= lane.p50 && lane.p50 <= lane.p90 && lane.p10 >= 3 && lane.p90 <= 4 + 40 / 24 + 1e-9, JSON.stringify(lane));
ok('leg transit has one definition in metrics.ts', !!OTHER_DEFINITIONS.legTransit && legTransitDays(ships[0].legs[0]) === 3 + 40 / 24);
ok('exceptions on the carrier\'s legs opened in the quarter, by rule, with how many are open', r.exceptions.total === 3 && r.exceptions.open === 2 && r.exceptions.byRule[0].rule === 'LATE' && r.exceptions.byRule[0].n === 2, JSON.stringify(r.exceptions));
ok('claims against the carrier opened in the quarter', r.claims.opened === 2 && r.claims.open === 1 && r.claims.byKind.some((k) => k.kind === 'Damage'));
ok('emissions intensity carries its range and says it is estimated', !!r.emissions && r.emissions.intensity.lo < r.emissions.intensity.kg && r.emissions.intensity.kg < r.emissions.intensity.hi && r.emissions.placeholder);
const rate = r.rates[0];
ok('the carrier\'s own rate is set against the market figure on its lane', r.rates.length === 1 && rate.rate === 64000 && !!rate.market && Math.abs(rate.market.diffPct - 4000 / 60000) < 1e-9, JSON.stringify(rate.market));
ok('and against the should-cost estimate, road only', !!rate.should && /Your rate is/.test(rate.should.text), JSON.stringify(rate.should));

// 3. actions carried forward and ticked
ok('an action from an earlier review still open is carried forward', r.actions.some((a) => a.id === 'a1' && a.carried && !a.ticked));
ok('an action done before the quarter is left out', !r.actions.some((a) => a.id === 'a2'));
ok('an action done in the quarter is shown ticked', r.actions.some((a) => a.id === 'a3' && a.ticked && a.carried));
ok('an action agreed in the quarter is shown, not carried', r.actions.some((a) => a.id === 'a4' && !a.carried));
ok('another carrier\'s action never appears, and the wrong carrier cannot tick it', !r.actions.some((a) => a.id === 'b1') && actions.get('b1')!.doneAt === null);
const next = actionsFor(actions, 'DLV', quarterBounds(2026, 4));
ok('next quarter carries only what is still open', next.map((a) => a.id).join() === 'a1,a4');
ok('an empty action is refused in words', actionError({ text: ' ', partyId: 'DLV' }) === 'Write what was agreed.' && actionError({ text: 'x'.repeat(301), partyId: 'DLV' })?.includes('300') === true && actionError({ text: 'ok', partyId: 'NOPE' }) === 'Choose a carrier.');
ok('a contributor can agree and tick actions', roleFor('CARRIER_ACTION_SET') === 'contributor' && roleFor('CARRIER_ACTION_DONE') === 'contributor');

// 4. nothing about any other carrier, anywhere in the pack
const sheets = reviewSheets(r, true);
const text = JSON.stringify({ summary: reviewSummary(r), sheets, r });
const others = PARTIES.filter((p) => p.id !== 'DLV');
const leaks = others.filter((p) => text.includes(p.name) || new RegExp(`\\b${p.id}\\b`).test(text) || (p.code && p.code !== 'DLV' && new RegExp(`\\b${p.code}\\b`).test(text)));
ok('no other carrier\'s name, id or code appears in the summary, the sheets or the pack', leaks.length === 0, leaks.map((p) => p.name).join(', '));
ok('no other carrier\'s rate appears', !text.includes('71000') && !text.includes('71,000'));
ok('the pack never says what the team charges its clients', !/margin|revenue|sell rate|client rate/i.test(text));

// 5. the workbook
ok('four sheets: summary, transit, rates, actions', sheets.map((s) => s.title).join('|') === `Review ${q3.key}|Transit by lane|Your rates|Agreed actions`);
ok('it is addressed to the carrier and marked simulated', sheets.every((s) => s.audience === 'carrier' && s.simulated));
const rateCols = exportColumns(sheets[2]).map((c) => c.label);
ok('the rate and should-cost columns survive the export', rateCols.includes('Your rate') && rateCols.includes('Against the should-cost estimate') && rateCols.includes('Against market'), rateCols.join(', '));
ok('a carrier\'s workbook is not stamped for internal use', !noteLines(sheets[0], 0).join(' ').includes('internal'));

done();
