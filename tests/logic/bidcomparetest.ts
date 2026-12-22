import { axisFor, judge, limitAt, rowsFromLane, rowsFromLeg, type CompareRow } from '../../src/kernel/bidcompare';
import { rankLane, sampleBids, type BidState, type Perf, type Rfq } from '../../src/kernel/rfq';
import type { Ranked, Scorecard } from '../../src/kernel/orders';
import { closedSpans, DEFAULT_ROAD_TIMING, legTime, type NoEntry } from '../../src/kernel/roadtime';
import { planTrips } from '../../src/kernel/trips';
import { hourTicks, tripLine } from '../../src/kernel/triptimeline';
import { done, ok } from './_ok';

// ---------- limits on offers ----------
const row = (id: string, price: number, rate: [number, number, number] | null, transit: number | null, co2: number | null = 100): CompareRow => ({ id, name: id, price, transit, co2, onTime: rate && { legs: 20, onTime: Math.round(rate[0] * 20), rate: rate[0], lo: rate[1], hi: rate[2], of: 'legs' } });
const a = row('A', 100, [0.9, 0.7, 0.97], 3);
const b = row('B', 80, [0.6, 0.4, 0.78], 5);
const c = row('C', 90, null, null);
ok('no limits rule nobody out', [a, b, c].every((r) => !judge(r, {}).out.length));
ok('a limit is met at the limit itself', !judge(a, { price: 100 }).out.length && !judge(a, { onTime: 0.9 }).out.length);
ok('price and transit are at most, on time at least', judge(a, { price: 99 }).out[0] === 'price' && judge(b, { transit: 4 }).out[0] === 'transit' && judge(b, { onTime: 0.8 }).out[0] === 'onTime');
ok('every missed limit is named', judge(b, { transit: 4, onTime: 0.8 }).out.join() === 'onTime,transit');
ok('a missing figure is unknown, not out', judge(c, { onTime: 0.8, transit: 1 }).out.length === 0 && judge(c, { onTime: 0.8, transit: 1 }).unknown.length === 2);
ok('a range that crosses the limit is unsure', judge(a, { onTime: 0.8 }).unsure && !judge(b, { onTime: 0.8 }).unsure);
const ax = axisFor([a, b, c], 'price')!;
ok('the axis holds every value', ax.min < 80 && ax.max > 100 && ax.ticks.length >= 2 && ax.ticks.every((t) => t >= ax.min && t <= ax.max), JSON.stringify(ax));
const ot = axisFor([a, b, c], 'onTime')!;
ok('the on-time axis holds the ranges and stops at 100%', ot.min <= 0.4 && ot.max <= 1 && ot.max >= 0.97, JSON.stringify(ot));
ok('no axis without a figure', axisFor([c], 'transit') === null);
ok('one value still makes an axis', axisFor([a], 'price')!.max > axisFor([a], 'price')!.min);
ok('the open end is no limit', limitAt(999, ax, 'atMost') === undefined && limitAt(-1, ot, 'atLeast') === undefined && limitAt(ax.min, ax, 'atMost') === ax.min);

// ---------- rows come from the rankings ----------
const lane = { key: 'ocean|INNSA|NLRTM', mode: 'ocean' as const, from: 'INNSA', to: 'NLRTM', volume: 20, units: 1, basis: 'container' as const, equipment: '40HC', weightKg: 9000 };
const rfq: Rfq = { id: 'r1', title: 'T', lanes: [lane], dueAt: 1, lateCostPerDayInr: 1000, maxShare: 0.7 };
const sample = sampleBids(rfq, new Map(), 0, 1);
ok('practice bids state a made-up transit time and stay marked as practice', sample.length > 1 && sample.every((x) => x.transitDays! > 0 && x.via === 'sample' && /simulated/.test(x.note!)), sample.map((x) => x.transitDays).join());
ok('the same tender gives the same practice transit', JSON.stringify(sampleBids(rfq, new Map(), 0, 1)) === JSON.stringify(sample));
const perf = (partyId: string): Perf => (partyId === sample[0].partyId ? { partyId, basis: 'none', n: 0, late: 0, pLate: NaN, lo: 0, hi: 1, daysWhenLate: NaN } : { partyId, basis: 'lane', n: 40, late: 4, pLate: 0.1, lo: 0.04, hi: 0.23, daysWhenLate: 2 });
const lr = rankLane(rfq, lane, sample.map((x): BidState => ({ ...x, by: 'x', at: 0, revisions: 0 })), perf, new Map());
const rows = rowsFromLane(lr);
ok('tender rows keep the ranking order and its price', rows.every((r, i) => r.id === lr.rows[i].bid.id && r.price === lr.rows[i].priceInr));
const known = rows.find((r) => r.onTime)!;
ok('on time is the other side of late, range too', Math.abs(known.onTime!.rate - 0.9) < 1e-9 && Math.abs(known.onTime!.lo - 0.77) < 1e-9 && Math.abs(known.onTime!.hi - 0.96) < 1e-9 && known.onTime!.onTime === 36);
ok('no delivered legs gives no record, not the average', rows.find((r) => r.id === sample[0].id)!.onTime === null);
const leg = rowsFromLeg([{ partyId: 'MAEU', rateInr: 5, transitH: 48, co2Kg: 7 } as Ranked, { partyId: 'HLCU', rateInr: 6, transitH: 24, co2Kg: 8 } as Ranked], new Map([['MAEU', { partyId: 'MAEU', legs: 10, onTime: 9 } as Scorecard]]));
ok('a leg’s record is the plain count with its range', leg[0].onTime!.rate === 0.9 && leg[0].onTime!.lo < 0.9 && leg[0].onTime!.hi > 0.9 && leg[1].onTime === null && leg[0].transit === 2);

// ---------- trucks on one clock ----------
const ist = (d: number, h: number, m = 0) => Date.UTC(2026, 11, d, h, m) - 5.5 * 36e5;
const T = DEFAULT_ROAD_TIMING;
const win: NoEntry = { id: 'w', city: 'Pune', places: ['P'], days: [1, 2, 3, 4, 5, 6, 7], from: '07:00', to: '11:00', vehicles: ['light', 'medium', 'heavy'], source: 't', checkedAt: 0 };
for (const [what, lt] of [['with stops and a wait', legTime(ist(21, 2), { trunk: 250 }, T, { windows: [win] })], ['with a night rest', legTime(ist(21, 21), { trunk: 160 }, { ...T, nightRest: true })]] as const) {
  const sum = (k: string) => lt.spans.filter((s) => s.kind === k).reduce((x, s) => x + (s.to - s.from) / 6e4, 0);
  ok(`the spans add up to the parts, ${what}`, Math.abs(sum('drive') - lt.driveMin) < 1e-6 && Math.abs(sum('stop') - lt.stopMin) < 1e-6 && Math.abs(sum('rest') - lt.restMin) < 1e-6 && Math.abs(sum('wait') - lt.waitMin) < 1e-6);
  ok(`the spans follow one another, ${what}`, lt.spans.every((s, i) => s.to > s.from && (!i || Math.abs(s.from - lt.spans[i - 1].to) < 1)) && lt.spans[lt.spans.length - 1].to === lt.arriveAt);
}
const cl = closedSpans([win], ist(21, 9), ist(22, 8));
ok('closed hours are cut to the time asked for', cl.length === 2 && cl[0].from === ist(21, 9) && cl[0].to === ist(21, 11) && cl[1].from === ist(22, 7) && cl[1].to === ist(22, 8), JSON.stringify(cl));
const night: NoEntry = { ...win, days: [1], from: '22:00', to: '06:00' }; // 21 Dec 2026 is a Monday
ok('a window past midnight belongs to the day it starts', closedSpans([night], ist(22, 0), ist(23, 12)).map((s) => s.to).join() === String(ist(22, 6)));
ok('windows that touch are one closed time', closedSpans([win, { ...win, from: '11:00', to: '13:00' }], ist(21, 0), ist(21, 20)).length === 1);

const pts = [{ id: 'O', lat: 19, lon: 73 }, { id: 'P', lat: 18.5, lon: 73.9 }, { id: 'Q', lat: 17.7, lon: 75.9 }];
const order = (id: string, destination: string) => ({ id, ref: id, destination, weightKg: 500, volumeCbm: 3, readyAt: 0, requiredAt: ist(30, 0) });
const settings = { departAt: ist(21, 6), speedKmh: 40, serviceMin: 45, timing: T, noEntry: [win] };
const plan = planTrips('O', [order('1', 'P'), order('2', 'Q')], pts, settings);
ok('a plan to look at', plan.trips.length > 0);
for (const t of plan.trips) {
  const l = tripLine(t, plan.settings, (id) => pts.find((p) => p.id === id));
  ok('a truck’s line runs unbroken from leaving to the end of its last stop', l.spans[0].from === t.leaveAt && l.spans.every((s, i) => !i || Math.abs(s.from - l.spans[i - 1].to) < 1) && l.end === t.stops[t.stops.length - 1].arriveAt + 45 * 6e4);
  ok('each stop starts at the plan’s arrival', t.stops.every((s, i) => l.spans.find((x) => x.kind === 'serve' && x.stop === i)!.from === s.arriveAt));
  ok('a wait lies inside the closed hours', l.spans.filter((s) => s.kind === 'wait').every((s) => l.closed.some((x) => x.from <= s.from + 1 && x.to >= s.to - 1)));
}
const flat = planTrips('O', [order('1', 'P')], pts, { departAt: ist(21, 6), speedKmh: 40, serviceMin: 45 });
ok('a plan without road times still draws', tripLine(flat.trips[0], flat.settings, () => undefined).spans.map((s) => s.kind).join() === 'drive,serve');
const tk = hourTicks(ist(21, 6), ist(23, 6), 8);
ok('ticks are round and few', tk.length > 1 && tk.length <= 9 && tk.every((x) => new Date(x.at).getMinutes() === 0));
done();
