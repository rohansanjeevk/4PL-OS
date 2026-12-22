// ML bench, volume forecast (#938): weeks are counted as the lane forecast counts them, the unfinished week and the cut
// first one are left out, the past check sees only earlier weeks and leaves the same gap as today's forecast, a trend is
// found, and pure noise is not called better.
import { ok, done } from './_ok';
import { judgeVolume, volumeFacts, volumeSeries } from '../../src/kernel/mlvolume';
import { fitVolume, MIN_WEEKS, YEAR_WEEKS } from '../../src/kernel/work/mlets';
import { VOLUME_MISS, volumeRows } from '../../src/kernel/metrics';
import { weeklyVolumes, weekStart, WEEK } from '../../src/kernel/allocation';
import { creationEvent, dueEvents, makePlan } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { rng } from '../../src/kernel/ids';

const now = Date.UTC(2026, 11, 2, 9); // a Wednesday
const thisWeek = weekStart(now);
const ships = Array.from({ length: 300 }, (_, i) => {
  const { id, plan, createdAt } = makePlan(i, 11, now, 200);
  const c = creationEvent(id, plan, createdAt);
  return project([c, ...dueEvents(project([c], now).get(id)!, new Set(), now)], now).get(id)!;
});

// ---- the series ----
const lanes = volumeSeries(ships, 'lane', now);
const vols = weeklyVolumes(ships);
const sum = (m?: Map<string, number>) => [...(m?.values() ?? [])].reduce((a, b) => a + b, 0);
ok('every lane week matches the lane forecast’s count', lanes.length > 3 && lanes.every((s) => s.y.every((v, i) => v === sum(vols.get(s.key)?.get(s.from + i * WEEK)))));
ok('the last week used is the one before this one', lanes.filter((s) => s.y.length).every((s) => s.from + s.y.length * WEEK === thisWeek));
ok('the first, cut-short week is left out', lanes.every((s) => s.from === Math.min(...vols.get(s.key)!.keys()) + WEEK));
ok('booked weeks start after this one', lanes.every((s) => s.booked.length === 4 && s.booked.every((v, i) => v === sum(vols.get(s.key)?.get(thisWeek + (i + 1) * WEEK)))));
const sites = volumeSeries(ships, 'site', now);
const site = sites[0];
const w0 = site.from + 3 * WEEK;
ok('a site adds up the lanes that end there', site.y[3] === [...vols].filter(([k]) => k.split('|')[2] === site.key).reduce((a, [, m]) => a + sum(m.get(w0)), 0));
const clients = volumeSeries(ships, 'client', now);
ok('a client counts each shipment once', clients.reduce((a, s) => a + s.total, 0) <= ships.length && clients.length > 1);
ok('busiest first', lanes.every((s, i) => !i || lanes[i - 1].total >= s.total));
ok('short history says so', !!volumeSeries(ships, 'lane', now - 150 * 864e5)[0].short);

// ---- the forecast ----
const r = rng(5);
const noise = Array.from({ length: 40 }, () => Math.round(10 + r() * 6));
const rising = Array.from({ length: 40 }, (_, i) => Math.round(10 + i * 2 + r() * 3));
const [a, again, up] = await Promise.all([fitVolume(noise), fitVolume(noise), fitVolume(rising)]);
ok('the same weeks give the same forecast', JSON.stringify(a) === JSON.stringify(again));
ok('4 weeks ahead, each inside its own range', a.methods.length === 2 && a.methods.every((m) => m.ahead.length === 4 && m.ahead.every((w) => w.lo <= Math.round(w.mid) && Math.round(w.mid) <= w.hi && w.lo >= 0 && Number.isInteger(w.lo) && Number.isInteger(w.hi))));
ok('made from 12 past dates of 4 weeks', a.methods.every((m) => m.past.length === 12 && m.past.every((p) => p.length === 4)));
ok('the newest past forecast ends on the last known week, after a gap of one', a.methods[0].past[11].map((x) => x.actual).join() === noise.slice(-4).join());
// what came later must not change an earlier forecast
const changed = await fitVolume([...noise.slice(0, -4), 99, 99, 99, 99]);
ok('a past forecast does not see the weeks it is checked on', changed.methods.every((m, i) => m.past[11].every((x, h) => x.mid === a.methods[i].past[11][h].mid && x.lo === a.methods[i].past[11][h].lo && x.hi === a.methods[i].past[11][h].hi)));
const ju = judgeVolume(up);
ok('a steady rise is found and called better than the average', ju.used.method === 'ets' && ju.change.verdict === 'better', JSON.stringify(ju.scores.map((s) => [s.method, s.miss.value])));
ok('and carried on', up.methods[1].ahead[3].mid > rising[39]);
const jn = judgeVolume(a);
ok('noise is not called better', jn.change.verdict !== 'better', jn.change.verdict);
ok('the plain average is used unless another way is clearly closer', jn.used.method === 'average');
ok('ways are listed closest first', jn.scores.every((s, i) => !i || jn.scores[i - 1].miss.value! <= s.miss.value!));
ok('weeks inside the range are counted over every test', jn.used.tests === 48 && jn.used.inside <= 48);
const long = await Promise.all([31, 32, 33, 34, 35, 36].map((s) => { const z = rng(s); return fitVolume(Array.from({ length: 50 }, () => Math.round(6 + z() * 8))); }));
const held = long.flatMap((m) => m.methods.flatMap((x) => x.past.flat())).map((x) => x.actual >= x.lo && x.actual <= x.hi);
const share = held.filter(Boolean).length / held.length;
ok('the range holds about 8 weeks in 10', share > 0.72 && share < 0.92, share.toFixed(2));
const has = async (y: number[]) => (await fitVolume(y)).methods.some((m) => m.method === 'lastYear');
ok('the same week last year joins once every past date has a year behind it', !(await has([...noise, ...noise].slice(0, YEAR_WEEKS - 1))) && (await has([...noise, ...noise].slice(0, YEAR_WEEKS))));
const zeros = await fitVolume(Array.from({ length: 30 }, (_, i) => (i % 5 ? 0 : 1)));
ok('weeks with nothing do not break it', zeros.methods.length >= 1 && zeros.methods.every((m) => m.ahead.every((w) => Number.isFinite(w.mid))));
let refused = '';
await fitVolume(noise.slice(0, MIN_WEEKS - 1)).catch((e: Error) => (refused = e.message));
ok('too few weeks are refused', /at least 20/.test(refused) && MIN_WEEKS === 20);
ok('the shortest allowed history still gives 8 past dates', (await fitVolume(noise.slice(0, MIN_WEEKS))).methods[0].past.length === 8);
ok('the measure is a plain average', VOLUME_MISS.calc(volumeRows([1, 2, 3])).value === 2);
const f = volumeFacts([0, 0, 1, 1, 1, 1, 3, 3, 3, 3]);
ok('the facts are the last 8 weeks', f.level === 2 && f.before4 === 1 && f.last4 === 3 && f.low === 1 && f.high === 3);
done();
