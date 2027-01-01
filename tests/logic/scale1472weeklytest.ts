// #1472: the client weekly summary and the OS's own errors, as their tabs use them, at
// 10,000 simulated shipments (seed 1472, 180 days, 105,332 events). The ranking after
// #1722 put the weekly summary for the four clients at ~136 ms and OS errors over all
// delivered at ~283 ms; the Quality tab windows OS errors to the selected range (30 days
// by default), so both were profiled on the tab-used paths offline. The weekly summary
// built a tracking row — milestones sorted, emissions worked out — for every shipment the
// client has ever had, though the week names a handful; it now builds rows only for the
// shipments its three lists name. OS errors replayed each delivered shipment twice through
// a whole folded state to read two figures; `predictedEtaAsOf` walks the same events
// keeping only each milestone's act/est in force, with the fold's order and recorded-at
// guards. Hashes were captured from the old code on this seeded log (2,000 shipments) and
// checked identical at 10,000 offline; the planted cases below pin the two against the
// old paths directly, including a repeated shipment id, a withdrawn shipment, another
// shipment's events in the log, preset act/est on a plan milestone, and a repeated leg
// seq whose last leg lacks the milestone code.
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { papersFor } from '../../src/kernel/practicepapers';
import { project, predictedEtaAsOf } from '../../src/kernel/projector';
import { weekly, trackingView, noticeAfterH, type NoticeRecord } from '../../src/kernel/client';
import { osErrors } from '../../src/kernel/quality';
import { DEFAULT_CONFIG } from '../../src/kernel/config';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const D = 864e5;
const H = 3600_000;
const now = Date.UTC(2026, 11, 28, 12);
const events: KernelEvent[] = [];
for (let i = 0; i < 2000; i++) {
  const { id, plan, createdAt } = makePlan(i, 1472, now, 180);
  const created = creationEvent(id, plan, createdAt);
  const fake = project([created], now).get(id)!;
  const due = dueEvents(fake, new Set(), now);
  events.push(created, ...due, ...papersFor(id, plan, due, createdAt, now));
}
const ships = project(events, now);
const list = [...ships.values()];
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
};
for (const [client, want] of [['VEL', '36754a79'], ['KES', 'd3e2d581'], ['AUR', 'a7f51ad4'], ['NWA', '673631c4']] as const) {
  const got = hash(JSON.stringify(weekly(list, client, now, [])));
  ok(`seeded weekly ${client} unchanged`, got === want, got);
}
const delivered = list.filter((s) => s.actualDelivery != null);
const light = (evs: KernelEvent[], asOf: number) => predictedEtaAsOf(evs, now, asOf) as ShipmentState | undefined;
const osAll = osErrors(delivered, light);
// #1447, by design: the replay anchors 72/24 h before the planned delivery (the predkeep
// moments), not the actual, so both OS hashes and counts move on purpose (see
// scale1472predtest); the light replay still matches the fold below.
ok('seeded OS errors, all delivered, at the planned-date anchor (#1447)', osAll.length === 3979 && hash(JSON.stringify(osAll)) === '8f2f2069', `${osAll.length} ${hash(JSON.stringify(osAll))}`);
const win30 = delivered.filter((s) => s.actualDelivery! >= now - 30 * D && s.actualDelivery! < now);
const os30 = osErrors(win30, light);
ok('seeded OS errors, 30-day window, at the planned-date anchor (#1447)', os30.length === 646 && hash(JSON.stringify(os30)) === '648ef529', `${os30.length} ${hash(JSON.stringify(os30))}`);
// the light replay is the fold's two figures on the seeded logs themselves, both leads
ok('light replay matches the fold on seeded shipments', delivered.slice(0, 60).every((s) =>
  [72, 24].every((lead) => {
    const asOf = s.actualDelivery! - lead * H;
    const fold = [...project(s.events, now, asOf).values()][0];
    const lite = predictedEtaAsOf(s.events, now, asOf);
    return fold?.predictedEta === lite?.predictedEta && fold?.actualDelivery === lite?.actualDelivery;
  })));

// ---- weekly against the old whole-list rows, planted ----
const ship = (id: string, opts: any = {}): any => ({
  id,
  plan: { ref: id.toUpperCase(), clientId: 'KES', origin: 'CNSHA', destination: 'INNSA', incoterm: 'FOB', refs: { PO: 'PO-' + id }, legs: [], weightKg: 100, pieces: 1 },
  createdAt: now - 30 * D, plannedEta: now - 2 * D, predictedEta: now + D, status: 'In transit', currentLeg: 1,
  legs: [{ seq: 1, mode: 'ocean', partyId: 'MAEU', from: 'CNSHA', to: 'INNSA', details: {}, status: 'active', milestones: [{ code: 'DEPARTED', plannedAt: now - 20 * D, locationId: 'CNSHA', act: now - 19 * D }, { code: 'DELIVERED', plannedAt: now - 2 * D, locationId: 'INNSA' }] }],
  modes: ['ocean'], events: [], disruptions: [], podUploaded: false, driftH: 0, lastEventAt: now - D,
  ...opts,
});
const oldWeekly = (all: ShipmentState[], clientId: string, to: number, notices: NoticeRecord[]) => {
  const from = to - 7 * D;
  const mine = all.filter((s) => s.plan.clientId === clientId);
  const rows = new Map(trackingView(mine, clientId).map((r) => [r.id, r]));
  const row = (s: ShipmentState) => rows.get(s.id)!;
  const inTransit = mine.filter((s) => !s.actualDelivery && s.createdAt < to).map(row);
  const del = mine.filter((s) => s.actualDelivery && s.actualDelivery >= from && s.actualDelivery < to).map(row);
  return {
    clientId, from, to, delivered: del,
    booked: mine.filter((s) => s.createdAt >= from && s.createdAt < to).map(row),
    inTransit, late: inTransit.filter((r) => r.lateH >= noticeAfterH(r.mode)),
    noticesSent: notices.filter((n) => n.clientId === clientId && n.kind === 'delay' && n.at >= from && n.at < to).length,
    deliveredCo2Kg: Math.round(del.reduce((a, r) => a + r.co2Kg, 0)),
    deliveredCo2MeasuredKg: Math.round(del.reduce((a, r) => a + r.co2MeasuredKg, 0)),
  };
};
const notices: NoticeRecord[] = [
  { shipmentId: 'a', clientId: 'KES', kind: 'delay', at: now - 7 * D, actor: 'x' },
  { shipmentId: 'a', clientId: 'KES', kind: 'delay', at: now, actor: 'x' },
  { shipmentId: 'a', clientId: 'KES', kind: 'weekly', at: now - D, actor: 'x' },
  { shipmentId: 'a', clientId: 'VEL', kind: 'delay', at: now - D, actor: 'x' },
];
const planted: any[] = [
  ship('a', { actualDelivery: now - 7 * D }), // delivered at the window's first instant
  ship('b', { actualDelivery: now }), // delivered at `to`: outside
  ship('c', { createdAt: now - 7 * D }), // booked at the first instant, in transit, late
  ship('d', { createdAt: now }), // created at `to`: neither booked nor in transit
  ship('e', { predictedEta: now - 2 * D }), // in transit, not late
  ship('f', { actualDelivery: now - 30 * D }), // delivered long ago: no row needed
  ship('g', { plan: { ...ship('g').plan, clientId: 'VEL' }, actualDelivery: now - D }), // another client
  ship('h', { createdAt: now - D, actualDelivery: now - 12 * H }), // booked and delivered
];
ok('weekly matches the old whole-list rows on planted shipments', JSON.stringify(weekly(planted, 'KES', now, notices)) === JSON.stringify(oldWeekly(planted, 'KES', now, notices)));
const dup: any[] = [ship('x', { actualDelivery: now - D }), ship('x', { actualDelivery: now - 40 * D, predictedEta: now + 5 * D }), ship('y', {})];
ok('weekly with a repeated shipment id keeps the old rows', JSON.stringify(weekly(dup, 'KES', now, [])) === JSON.stringify(oldWeekly(dup, 'KES', now, [])));

// ---- the light replay against the fold, planted logs ----
const plan = (legs: any[], sim?: any) => ({ ref: 'Z', clientId: 'KES', origin: 'CNSHA', destination: 'INNSA', incoterm: 'FOB', refs: {}, weightKg: 1, pieces: 1, legs, ...(sim ? { sim } : {}) });
const leg = (seq: number, ms: any[]) => ({ seq, mode: 'ocean', partyId: 'MAEU', from: 'CNSHA', to: 'INNSA', details: {}, milestones: ms });
const ms = (code: string, plannedAt: number, extra: any = {}) => ({ code, plannedAt, locationId: 'INNSA', ...extra });
const ev = (type: string, extra: any = {}): any => ({ id: Math.random().toString(36), aggregateId: 'z', shipmentId: 'z', type, occurredAt: now - 40 * D, recordedAt: now - 40 * D, source: 'sim', actor: 'sim', ...extra });
const createdEv = (p: any, at = now - 40 * D) => ev('SHIPMENT_CREATED', { plan: p, occurredAt: at, recordedAt: at });
const mile = (classifier: string, code: string, legSeq: number, at: number, recordedAt: number) => ev('MILESTONE', { classifier, code, legSeq, at, locationId: 'INNSA', occurredAt: recordedAt, recordedAt });
const twoLegs = plan([leg(1, [ms('DEPARTED', now - 30 * D), ms('ARRIVED', now - 10 * D)]), leg(2, [ms('DELIVERED', now - 5 * D)])]);
const cfgPrior = { ...DEFAULT_CONFIG, eta: { version: 1, laneDelayH: { Manual: 48, Rough: 96 } } };
const logs: [string, KernelEvent[], number, any?][] = [
  ['plain, estimates in force', [createdEv(twoLegs), mile('ACT', 'DEPARTED', 1, now - 29 * D, now - 29 * D), mile('EST', 'ARRIVED', 1, now - 8 * D, now - 20 * D), mile('EST', 'ARRIVED', 1, now - 9 * D, now - 21 * D)], now - 15 * D],
  ['already delivered at asOf', [createdEv(twoLegs), mile('ACT', 'DELIVERED', 2, now - 4 * D, now - 4 * D)], now - 3 * D],
  ['withdrawn', [createdEv(twoLegs), ev('SHIPMENT_WITHDRAWN', { recordedAt: now - 20 * D })], now - 10 * D],
  ['withdrawn after asOf', [createdEv(twoLegs), ev('SHIPMENT_WITHDRAWN', { recordedAt: now - 2 * D })], now - 10 * D],
  ['no creation yet', [mile('ACT', 'DEPARTED', 1, now - 29 * D, now - 29 * D)], now - 10 * D],
  ['creation after asOf', [createdEv(twoLegs, now - 5 * D)], now - 10 * D],
  ['act recorded out of order, ties', [createdEv(twoLegs), mile('ACT', 'DEPARTED', 1, now - 28 * D, now - 20 * D), mile('ACT', 'DEPARTED', 1, now - 31 * D, now - 25 * D), mile('ACT', 'DEPARTED', 1, now - 27 * D, now - 20 * D)], now - 10 * D],
  ['est ties keep the later-written', [createdEv(twoLegs), mile('EST', 'DELIVERED', 2, now - 3 * D, now - 20 * D), mile('EST', 'DELIVERED', 2, now - 6 * D, now - 20 * D)], now - 10 * D],
  ['unknown leg and code ignored', [createdEv(twoLegs), mile('ACT', 'DELIVERED', 9, now - 4 * D, now - 4 * D), mile('ACT', 'CUSTOMS_CLEARED', 1, now - 9 * D, now - 9 * D)], now - 3 * D],
  ['repeated leg seq, last leg lacks the code', [createdEv(plan([leg(1, [ms('DEPARTED', now - 30 * D), ms('DELIVERED', now - 5 * D)]), leg(1, [ms('ARRIVED', now - 10 * D)])])), mile('ACT', 'DELIVERED', 1, now - 4 * D, now - 4 * D), mile('ACT', 'ARRIVED', 1, now - 9 * D, now - 9 * D)], now - 3 * D],
  ['preset act and est on plan milestones', [createdEv(plan([leg(1, [ms('DEPARTED', now - 30 * D, { act: now - 28 * D, actRecordedAt: now - 28 * D }), ms('DELIVERED', now - 5 * D, { est: now - 3 * D })])]))], now - 10 * D],
  ['preset act on the last milestone', [createdEv(plan([leg(1, [ms('DELIVERED', now - 5 * D, { act: now - 4 * D })])]))], now - 3 * D],
  ['another shipment in the log', [createdEv(twoLegs), { ...mile('ACT', 'DELIVERED', 2, now - 4 * D, now - 4 * D), shipmentId: 'other' }], now - 3 * D],
  ['another shipment first in the log', [{ ...createdEv(twoLegs), shipmentId: 'other', id: 'oc' }, createdEv(twoLegs)], now - 3 * D],
  ['learned lane prior', [createdEv(twoLegs), mile('ACT', 'DEPARTED', 1, now - 30 * D, now - 30 * D)], now - 10 * D, cfgPrior],
  ['learned lane prior, sim profile', [createdEv(plan(twoLegs.legs, { profile: 'Rough' }))], now - 10 * D, cfgPrior],
  ['NaN act', [createdEv(twoLegs), mile('ACT', 'DELIVERED', 2, NaN, now - 4 * D)], now - 3 * D],
  ['NaN est', [createdEv(twoLegs), mile('EST', 'DELIVERED', 2, NaN, now - 20 * D)], now - 10 * D],
  ['second creation ignored', [createdEv(twoLegs), createdEv(plan([leg(1, [ms('DELIVERED', now - D)])]), now - 39 * D)], now - 10 * D],
];
for (const [name, log, asOf, cfg] of logs) {
  const fold = [...project(log, now, asOf, cfg).values()][0];
  const lite = predictedEtaAsOf(log, now, asOf, cfg);
  const same = (a: any, b: any) => a === b || (Number.isNaN(a) && Number.isNaN(b));
  ok(`light replay matches the fold: ${name}`, same(fold?.predictedEta, lite?.predictedEta) && same(fold?.actualDelivery, lite?.actualDelivery),
    `fold ${fold?.predictedEta}/${fold?.actualDelivery} lite ${lite?.predictedEta}/${lite?.actualDelivery}`);
}
done();
