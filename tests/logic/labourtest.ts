// Labour planning (#176): work per unit as the twin counts it, people needed per shift with the forecast's
// range, planned from the roster or entered, the gap and its cost, and the forecast index for a site.
import { ok, done } from './_ok';
import { minutesPerUnit, unitsOf, plan, projectLabour, forecastIndex, weekdayProfile, FLAT_WEEK, ON_TASK, HORIZON_DAYS, TYPICAL_RATES } from '../../src/kernel/labour';
import { TYPICAL_PACE, distances, pickDistance, simulate, type WhSetup, type Day } from '../../src/kernel/whtwin';
import { allows } from '../../src/kernel/roles';

const D = 864e5;
const now = Date.UTC(2026, 11, 17, 6);
const people = { receive: 2, putaway: 2, pick: 6, pack: 2, load: 2 };
const s: WhSetup = { site: 'BHW', layout: { docks: 4, staging: 100, aisles: 4, bays: 10, aisleM: 4, bayM: 1.5 }, pace: { ...TYPICAL_PACE }, paceOwn: false, shifts: [{ label: 'Morning', from: 6, to: 14, people: { ...people } }, { label: 'Afternoon', from: 14, to: 18, people: { ...people } }] };
// a worked day: 100 orders of 10 lines and 2 pallets; 10 trucks of 20 pallets
const day: Day = { orders: Array.from({ length: 100 }, () => ({ at: 400, lines: 10, pallets: 2, cutoff: 1000 })), trucks: Array.from({ length: 10 }, () => ({ at: 400, pallets: 20 })), fastShare: 0.8, basis: 'typical volumes' };
const u = unitsOf(day);
ok('the day’s units at each step', u.receive === 200 && u.putaway === 200 && u.pick === 1000 && u.pack === 100 && u.load === 200);
const m = minutesPerUnit(s);
const meanD = distances(s.layout).reduce((a, b) => a + b, 0) / 40;
ok('put away and picking carry travel as the twin counts it', m.receive === 3 && Math.abs(m.putaway - (2 + (2 * meanD) / 120)) < 1e-9 && Math.abs(m.pick - (0.6 + (2 * pickDistance(s.layout, false)) / 60 / 8)) < 1e-9);

const st0 = projectLabour([]);
const rows = plan(s, day, null, st0, now);
ok(`every shift of the next ${HORIZON_DAYS} days is planned`, rows.length === HORIZON_DAYS * 2 && rows[0].shift === 'Morning' && rows[1].shift === 'Afternoon');
// morning has 8 of 12 hours: pick work 1000 lines × m.pick × 8/12, over 480 minutes at 85%
const want = Math.ceil((1000 * m.pick * (8 / 12)) / (480 * ON_TASK));
ok('people needed is the shift’s share of the work over its minutes on task, rounded up', rows[0].needed.mid.pick === want && rows[0].needed.mid.receive === Math.ceil((200 * 3 * (8 / 12)) / (480 * ON_TASK)));
ok('with no forecast the low, middle and high are the same', rows[0].total.lo === rows[0].total.needed && rows[0].total.hi === rows[0].total.needed);
ok('planned is the roster until someone enters the day', rows[0].plannedBy === 'roster' && rows[0].planned.pick === 6);
ok('the gap is planned less needed at each step', rows[0].gap.pick === 6 - want && rows[0].total.gap === rows[0].total.planned - rows[0].total.needed);

// a forecast range: short at the middle, sure short below the low end
const thin: WhSetup = { ...s, shifts: s.shifts.map((x) => ({ ...x, people: { ...people, pick: 1, receive: 1 } })) };
const busy = plan(thin, day, { mid: 2, lo: 1.8, hi: 2.4, lanes: 2, weekday: FLAT_WEEK }, st0, now)[0];
ok('a forecast scales the work, with the range carried through', busy.needed.mid.pick >= 2 * want - 1 && busy.needed.lo.pick <= busy.needed.mid.pick && busy.needed.mid.pick <= busy.needed.hi.pick && busy.total.lo < busy.total.hi);
ok('planned below the low end is sure to be short', busy.state === 'sure short');
const edge = plan(thin, day, { mid: 1, lo: 0.3, hi: 1.5, lanes: 1, weekday: FLAT_WEEK }, projectLabour([]), now)[0];
ok('planned below the middle but not the low end is short', edge.state === 'short', JSON.stringify(edge.needed));
ok('closing a gap is priced at the hourly rates for the shift’s hours', busy.closeInr.overtime === -Object.values(busy.gap).filter((g) => g < 0).reduce((a, g) => a + g, 0) * 8 * TYPICAL_RATES.overtime && busy.closeInr.agency > busy.closeInr.overtime);

// entered plans and rates
let t = 1;
const E = (x: any) => ({ id: 'e' + t, aggregateId: '_labour', shipmentId: '_labour', occurredAt: t, recordedAt: t++, source: 'manual', actor: 'u', ...x }) as any;
const d0 = new Date(now).toISOString().slice(0, 10);
const st = projectLabour([E({ type: 'LABOUR_PLANNED', site: 'BHW', day: d0, shift: 'Morning', people: { ...people, pick: 12 } }), E({ type: 'LABOUR_PLANNED', site: 'BHW', day: 'tomorrow', shift: 'Morning', people }), E({ type: 'LABOUR_RATES_SET', site: 'BHW', overtime: 300, agency: 400 })]);
const r2 = plan(s, day, null, st, now);
ok('people entered for a day and shift replace the roster for that shift only', r2[0].plannedBy === 'entered' && r2[0].planned.pick === 12 && r2[1].plannedBy === 'roster' && r2[2].plannedBy === 'roster');
ok('a plan with a malformed day is ignored', st.planned.size === 1);
ok("the site's own rates replace the typical ones", plan(thin, day, { mid: 3, lo: 3, hi: 3, lanes: 1, weekday: FLAT_WEEK }, st, now)[0].closeInr.overtime % 300 === 0 && st.rates.get('BHW')!.agency === 400);
ok('only an admin sets rates; anyone who can write plans people', !allows('contributor', 'LABOUR_RATES_SET') && allows('admin', 'LABOUR_RATES_SET') && allows('contributor', 'LABOUR_PLANNED'));

// people needed agrees with the twin: the roster set to what is needed keeps the twin's steps under full use
const matched: WhSetup = { ...s, shifts: s.shifts.map((x, i) => ({ ...x, people: { ...rows[i].needed.mid } })) };
const tw = simulate(matched, { ...day, orders: day.orders.map((o, i) => ({ ...o, at: 360 + (i % 60) * 8 })), trucks: day.trucks.map((x, i) => ({ ...x, at: 360 + i * 50 })) });
ok('staffed as needed, no step in the twin is busy all day', Object.values(tw.busy).every((b) => b.mid < 0.98), JSON.stringify(Object.fromEntries(Object.entries(tw.busy).map(([k, b]) => [k, b.mid.toFixed(2)]))));

// the forecast index over lanes ending at the site
const leg = (mode: string, from: string, to: string, at: number) => ({ mode, from, to, partyId: 'P', milestones: [{ plannedAt: at, act: at }] });
const ships: any[] = [];
for (let w = 1; w <= 8; w++) for (let i = 0; i < 10 + (w % 2); i++) ships.push({ legs: [leg('road', 'INNSA', 'BHW', now - w * 7 * D + D)] });
for (let w = 1; w <= 8; w++) ships.push({ legs: [leg('road', 'INNSA', 'GGN', now - w * 7 * D + D)] });
const ix = forecastIndex('BHW', ships, now)!;
ok('the index is the forecast over the recent average, for lanes ending at the site', ix.lanes === 1 && Math.abs(ix.mid - 1) < 0.15 && ix.lo <= ix.mid && ix.mid <= ix.hi);
ok('a site with no lanes into it has no forecast', forecastIndex('DUS', ships, now) === null);
// arrivals at the site on weekdays only: weekends get no work, weekdays 7/5 of the average
const wk: any[] = [];
for (let i = 1; i <= 56; i++) { const t = now - i * D; const dow = new Date(t).getUTCDay(); if (dow !== 0 && dow !== 6) for (let j = 0; j < 3; j++) wk.push({ legs: [leg('road', 'INNSA', 'BHW', t)] }); }
const prof = weekdayProfile('BHW', wk, now);
ok('each weekday is its share of recent arrivals against the average day', prof[0] === 0 && prof[6] === 0 && Math.abs(prof[2] - 7 / 5) < 1e-9 && Math.abs(prof.reduce((a, b) => a + b, 0) - 7) < 1e-9);
ok('with too few arrivals the week is even', weekdayProfile('BHW', wk.slice(0, 10), now).every((x) => x === 1));
const shaped = plan(s, day, { mid: 1, lo: 1, hi: 1, lanes: 1, weekday: prof }, st0, now);
ok('the plan follows the weekday: no one needed on a day with no arrivals', shaped.some((x) => new Date(x.day + 'T00:00:00Z').getUTCDay() === 0 && x.total.needed === 0) && shaped.some((x) => x.total.needed > rows[0].total.needed));
done();
