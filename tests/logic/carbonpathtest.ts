// Pathways to a client's carbon target (#183): four levers with their ranges, applied in order, ramped in month by
// month against the target; cost kept internal and dropped from the client version.
import { ok, done } from './_ok';
import { pathway, clientPathway, roadFill, LEVERS, PATH_ASSUMPTIONS, DEFAULT_PATH_SETTINGS, type LeverId, type PathSettings } from '../../src/kernel/carbonpath';
import { clientReport, modalShift, pathAt } from '../../src/kernel/carbonreport';
import { carrierIndex, legCo2 } from '../../src/kernel/carbon';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';
import type { ShipmentState } from '../../src/kernel/types';
import type { LoadState } from '../../src/kernel/orders';

const D = 864e5;
const now = Date.UTC(2026, 11, 17, 6);
let n = 0;
const leg = (seq: number, party: string, mode: string, from: string, to: string, start: number, days: number) => ({ seq, partyId: party, mode, from, to, details: {}, milestones: [{ code: 'A', plannedAt: start, act: start }, { code: 'B', plannedAt: start + days * D, act: start + days * D }] });
const ship = (client: string, deliveredAt: number, legs: ReturnType<typeof leg>[], weightKg = 6000) =>
  ({ id: `S${++n}`, plan: { clientId: client, weightKg, ref: `R${n}` }, actualDelivery: deliveredAt, legs, modes: [...new Set(legs.map((l) => l.mode))], mitigations: [] }) as unknown as ShipmentState;
const oceanEu = (client: string, at: number, trucker = 'DLV') => ship(client, at, [leg(1, 'MAEU', 'ocean', 'INNSA', 'NLRTM', at - 24 * D, 22), leg(2, trucker, 'road', 'NLRTM', 'DUS', at - 2 * D, 1)]);
const airEu = (client: string, at: number) => ship(client, at, [leg(1, 'LH', 'air', 'MAA', 'FRA', at - 3 * D, 1), leg(2, 'DLV', 'road', 'FRA', 'DUS', at - D, 0.5)]);
const india = (client: string, at: number, trucker: string, days: number) => ship(client, at, [leg(1, trucker, 'road', 'BHW', 'GGN', at - days * D, days)], 8000);

const ships: ShipmentState[] = [];
for (let i = 0; i < 10; i++) ships.push(airEu('AUR', now - (5 + i * 2) * D));
for (let i = 0; i < 4; i++) ships.push(oceanEu('AUR', now - (6 + i * 5) * D));
for (let i = 0; i < 6; i++) ships.push(india('AUR', now - (3 + i * 6) * D, 'TCI', 4));
for (let i = 0; i < 8; i++) ships.push(oceanEu('NWA', now - (4 + i * 4) * D, 'EUR'));
for (let i = 0; i < 4; i++) ships.push(india('NWA', now - (7 + i * 7) * D, 'VRL', 3));
// a delivery outside the 90-day window does not count
ships.push(airEu('AUR', now - 120 * D));

const none = new Map();
const only = (id: LeverId, extra: Partial<PathSettings> = {}): PathSettings => ({ ...DEFAULT_PATH_SETTINGS, levers: [id], ...extra });
const lever = (p: ReturnType<typeof pathway>, id: LeverId) => p.levers.find((l) => l.id === id)!;
const inWindow = (s: ShipmentState) => s.plan.clientId === 'AUR' && s.actualDelivery! >= now - 90 * D;
const roadT = (pred: (l: ShipmentState['legs'][number]) => boolean) =>
  ships.filter(inWindow).reduce((a, s) => a + s.legs.filter((l) => l.mode === 'road' && pred(l)).reduce((b, l) => b + legCo2(s, l).transportKg, 0), 0) / 3;

// 1. the starting point
const all = pathway(ships, 'AUR', now, null, DEFAULT_PATH_SETTINGS, none, none);
const rep = clientReport(ships, 'AUR', now - 90 * D, now);
ok('the starting point is the last 90 days of the client\'s deliveries', all.shipments === 20 && rep.shipments === 20, String(all.shipments));
ok('a month is the 90 days divided by three', Math.abs(all.kgMonth - rep.total.kg / 3) <= 1 && Math.abs(all.tkmMonth - rep.tkm / 3) <= 1);
ok('intensity now is the report\'s, with its range', Math.abs(all.current.kg - rep.intensity.kg) < 0.2 && all.current.lo < all.current.kg && all.current.hi > all.current.kg);
ok('the four levers, in the order they apply', all.levers.map((l) => l.id).join() === LEVERS.join() && all.levers.every((l) => l.on));
ok('every saving carries a range around it', all.levers.every((l) => l.savedKgMonth.lo <= l.savedKgMonth.kg && l.savedKgMonth.kg <= l.savedKgMonth.hi));
ok('every lever states its assumption and what it touches', all.levers.every((l) => l.assumption.length > 20 && l.scope.length > 5));
ok('the saving per tonne-km is the saving over the month\'s tonne-km', all.levers.every((l) => Math.abs(l.gPerTkm.kg - (l.savedKgMonth.kg * 1000) / all.tkmMonth) < 0.2));

// 2. each lever on its own
const ms = pathway(ships, 'AUR', now, null, only('modeShift'), none, none);
const shifts = modalShift(ships, 'AUR', now - 90 * D, now, 0.5, now - 180 * D, none, none);
const want = shifts.reduce((a, s) => a + Math.max(0, s.options[0]?.savedKgMonth.kg ?? 0), 0);
ok('mode shift is the emissions report\'s own figure for half of each lane', Math.abs(lever(ms, 'modeShift').savedKgMonth.kg - want) <= 1 && want > 0, `${lever(ms, 'modeShift').savedKgMonth.kg} vs ${want}`);
ok('mode shift moves air to sea and says how much slower it is', (lever(ms, 'modeShift').transitDays ?? 0) > 15, String(lever(ms, 'modeShift').transitDays));
ok('moving all of each lane saves more than half', lever(pathway(ships, 'AUR', now, null, only('modeShift', { shiftShare: 1 }), none, none), 'modeShift').savedKgMonth.kg > lever(ms, 'modeShift').savedKgMonth.kg);

const fl = pathway(ships, 'AUR', now, null, only('fullerLoads'), none, none);
const ratio = 1 - PATH_ASSUMPTIONS.fillDefault / 0.85;
ok('with no road loads planned, fill today is the stated default', lever(fl, 'fullerLoads').assumption.includes(`${Math.round(PATH_ASSUMPTIONS.fillDefault * 100)}%`) && lever(fl, 'fullerLoads').scope.includes('65% to 85%'));
ok('fuller trucks save a share of the trucks saved on every road lane', Math.abs(lever(fl, 'fullerLoads').savedKgMonth.kg - ratio * PATH_ASSUMPTIONS.fillSaving.kg * roadT(() => true)) <= 1);
ok('fuller trucks leave transit unmeasured', lever(fl, 'fullerLoads').transitDays === null && /not measured/.test(lever(fl, 'fullerLoads').transitNote));
ok('a fill target under today\'s fill saves nothing', lever(pathway(ships, 'AUR', now, null, only('fullerLoads', { fillTarget: 0.6 }), none, none), 'fullerLoads').savedKgMonth.kg === 0);
const loads = new Map<string, LoadState>([
  ['L1', { id: 'L1', clientId: 'AUR', equipment: { mode: 'road', type: '13.6 m trailer', count: 1, utilVol: 0.5, utilWt: 0.4, label: '' }, startAt: now - 10 * D, status: 'Delivered' } as unknown as LoadState],
  ['L2', { id: 'L2', clientId: 'NWA', equipment: { mode: 'road', type: '13.6 m trailer', count: 1, utilVol: 0.95, utilWt: 0.9, label: '' }, startAt: now - 10 * D, status: 'Delivered' } as unknown as LoadState],
  ['L3', { id: 'L3', clientId: 'AUR', equipment: { mode: 'road', type: '13.6 m trailer', count: 1, utilVol: 0.1, utilWt: 0.1, label: '' }, startAt: now - 200 * D, status: 'Delivered' } as unknown as LoadState],
]);
ok('fill today comes from the client\'s own road loads in the window', roadFill(loads, 'AUR', now - 90 * D, now)?.fill === 0.5 && roadFill(loads, 'AUR', now - 90 * D, now)?.loads === 1);
const flm = lever(pathway(ships, 'AUR', now, null, only('fullerLoads'), none, loads), 'fullerLoads');
ok('measured fill is named in the assumption and saves more when trucks run emptier', flm.assumption.includes('1 road load') && flm.savedKgMonth.kg > lever(fl, 'fullerLoads').savedKgMonth.kg);

const ev = lever(pathway(ships, 'AUR', now, null, only('electricTrucks'), none, none), 'electricTrucks');
const short = roadT((l) => l.to === 'DUS');
ok(`electric trucks count only road lanes of ${PATH_ASSUMPTIONS.evMaxKm} km or less`, Math.abs(ev.savedKgMonth.kg - PATH_ASSUMPTIONS.evCut.kg * short) <= 1 && ev.scope.startsWith('2 road lanes'), `${ev.savedKgMonth.kg} ${ev.scope}`);
ok('the electric range runs from the low cut on the low factors to the high cut on the high factors', ev.savedKgMonth.lo < ev.savedKgMonth.kg * (PATH_ASSUMPTIONS.evCut.lo / PATH_ASSUMPTIONS.evCut.kg) + 1 && ev.savedKgMonth.hi > ev.savedKgMonth.kg * (PATH_ASSUMPTIONS.evCut.hi / PATH_ASSUMPTIONS.evCut.kg));

const cr = lever(pathway(ships, 'AUR', now, null, only('carriers'), none, none), 'carriers');
const wantCr = (1 - carrierIndex('VRL') / carrierIndex('TCI')) * roadT((l) => l.from === 'BHW') + (1 - carrierIndex('EUR') / carrierIndex('DLV')) * roadT((l) => l.from === 'NLRTM');
ok('lower-carbon carriers switch each lane to the best carrier that has run it', Math.abs(cr.savedKgMonth.kg - wantCr) <= 1 && cr.scope.startsWith('2 lanes'), `${cr.savedKgMonth.kg} vs ${wantCr}`);
ok('a lane only one carrier runs is left alone', !cr.scope.includes('Lufthansa') && !cr.scope.includes(' LH'));
ok('the carrier switch reports the transit change from delivered legs', cr.transitDays !== null && cr.transitDays < 0, String(cr.transitDays));
ok('the carrier index is called simulated', /simulated/.test(cr.assumption));

// 3. levers in order: each works on what the earlier ones leave
ok('electric trucks save less after mode shift and fuller trucks than alone', lever(all, 'electricTrucks').savedKgMonth.kg < ev.savedKgMonth.kg);
ok('carriers save less after the road levers than alone', lever(all, 'carriers').savedKgMonth.kg < cr.savedKgMonth.kg);
const sumAlone = lever(ms, 'modeShift').savedKgMonth.kg + lever(fl, 'fullerLoads').savedKgMonth.kg + ev.savedKgMonth.kg + cr.savedKgMonth.kg;
ok('the pathway never counts the same tonne twice', all.levers.reduce((a, l) => a + l.savedKgMonth.kg, 0) < sumAlone);
const off = pathway(ships, 'AUR', now, null, { ...DEFAULT_PATH_SETTINGS, levers: ['modeShift', 'fullerLoads', 'carriers'] }, none, none);
ok('a lever left out still shows what it would add, marked as not chosen', !lever(off, 'electricTrucks').on && lever(off, 'electricTrucks').savedKgMonth.kg > 0);

// 4. month by month
const last = all.months[all.months.length - 1];
ok(`with no target the pathway runs ${PATH_ASSUMPTIONS.noTargetMonths} months from next month`, all.months.length === PATH_ASSUMPTIONS.noTargetMonths && all.months[0].month === Date.UTC(2027, 0, 1) && all.goal === null && all.meets === null);
ok('levers ramp in: intensity never rises month to month', all.months.every((m, i) => i === 0 || m.projected.kg <= all.months[i - 1].projected.kg));
const fullSave = all.levers.reduce((a, l) => a + l.savedKgMonth.kg, 0);
ok('once every lever is at full effect the projection is the starting point less every saving', Math.abs(last.projected.kg - ((all.kgMonth - fullSave) * 1000) / all.tkmMonth) < 0.5);
ok('the first month has only part of each slow lever', all.months[0].projected.kg > last.projected.kg);
ok('each month carries the range from the levers', all.months.every((m) => m.projected.lo <= m.projected.kg && m.projected.kg <= m.projected.hi));
const offLast = off.months[off.months.length - 1];
ok('a lever left out is not in the projection', offLast.projected.kg > last.projected.kg);

// 5. against a target
const target = { baseFrom: now - 90 * D, baseTo: now, baseIntensity: rep.intensity.kg, cutPct: 20, byDate: Date.UTC(2027, 11, 31) };
const p = pathway(ships, 'AUR', now, target, DEFAULT_PATH_SETTINGS, none, none);
ok('the pathway runs to the target date', p.months.length === 12 && p.months[11].month === Date.UTC(2027, 11, 1), String(p.months.length));
ok('each month carries the straight path to the target', p.months.every((m) => m.path !== null) && Math.abs(p.months[11].path! - pathAt(target, Date.UTC(2028, 0, 1))) < 0.1);
ok('the goal is the baseline less the cut', Math.abs(p.goal! - rep.intensity.kg * 0.8) < 0.1);
ok('meets the goal when the last month is at or under it', p.meets === (p.months[11].projected.kg <= p.goal!));
ok('the first month at or under the goal is named', p.reachesGoal === (p.months.find((m) => m.projected.kg <= p.goal!)?.month ?? null));
const hard = pathway(ships, 'AUR', now, { ...target, cutPct: 95 }, only('carriers'), none, none);
ok('a deep cut with one small lever falls short', hard.meets === false && hard.reachesGoal === null);

// 6. cost is internal
ok('cost and transit are kept apart from emissions', all.levers.every((l) => 'costInrMonth' in l && 'transitDays' in l && !('costKg' in l)));
ok('with no rate on file, cost says so rather than guessing', all.levers.every((l) => l.costInrMonth === null && /No rate/.test(l.costNote)));
const safe = clientPathway(all);
ok('the client version carries no cost', !JSON.stringify(safe).toLowerCase().includes('cost') && safe.levers.length === 4);
ok('the client version keeps the emissions and transit figures', safe.levers.every((l, i) => l.savedKgMonth.kg === all.levers[i].savedKgMonth.kg && l.transitDays === all.levers[i].transitDays));

// 7. no shipments, and the definition
const empty = pathway(ships, 'VEL', now, target, DEFAULT_PATH_SETTINGS, none, none);
ok('a client with no deliveries gets no months and no savings', empty.shipments === 0 && empty.months.length === 0 && empty.levers.every((l) => l.savedKgMonth.kg === 0));
ok('the pathway has a definition a client may read, with no word on cost', !!OTHER_DEFINITIONS.carbonPathway && /ramp/.test(OTHER_DEFINITIONS.carbonPathway.definition) && !/cost|margin|revenue/i.test(OTHER_DEFINITIONS.carbonPathway.definition));

done();
