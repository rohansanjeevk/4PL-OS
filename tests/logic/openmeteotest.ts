// Open-Meteo weather forecasts (#425): thresholds, points, the 3-hour pace and daily cap, the switches, and the worker
// pass against a stubbed Open-Meteo (the response shape captured from the real API on 20 Dec 2026). No network.
import { ok, done } from './_ok';
import { DEFAULT_POLICY, DEFAULT_THRESHOLDS, FEED_ID, feedOff, feedPoints, fetchDue, forecastWarnings, projectFeed, withdrawn, type FeedPoint } from '../../src/kernel/openmeteo';
import { projectWeather, warningErrors, type WarningEntry } from '../../src/kernel/weather';
import { weatherPass, type TeamWeather } from '../../server/weather/pass';
import { forecastUrl } from '../../server/weather/openmeteo';
import type { KernelEvent } from '../../src/kernel/types';
import { allows } from '../../src/kernel/roles';

const H = 36e5,
  D = 864e5;
const now = Date.UTC(2026, 11, 20, 6);
const day0 = Date.UTC(2026, 11, 20) / 1000; // Open-Meteo's daily times: seconds at each local midnight

// ---- thresholds
const pt: FeedPoint = { key: '95:364', lat: 19, lon: 72.8, name: 'Bhiwandi' };
const fc = (mm: (number | null)[]) => ({ utc_offset_seconds: 0, daily: { time: mm.map((_, i) => day0 + i * 86400), precipitation_sum: mm } });
const ws = forecastWarnings(pt, fc([10, 70, 120, 210, 64.4, null]), DEFAULT_THRESHOLDS, now);
ok('days over the threshold become warnings, under it none', ws.length === 3 && ws.map((w) => w.level).join() === 'yellow,orange,red', ws.map((w) => w.level).join());
ok('each is heavy rain on a circle, valid for its day', ws.every((w) => w.kind === 'rain' && w.area?.km === 30 && w.to - w.from === D && w.places.length === 0));
ok('marked as a forecast, not an official warning', ws.every((w) => /Open-Meteo forecast \(not an official warning\)/.test(w.source)));
ok('the warnings pass the kernel checks', ws.every((w) => warningErrors(w).length === 0), JSON.stringify(ws.map((w) => warningErrors(w))));
ok('the same cell and day keep their id when the level changes', forecastWarnings(pt, fc([10, 130]), DEFAULT_THRESHOLDS, now)[0].id === ws[0].id);
ok('a day already over is left out', forecastWarnings(pt, fc([300]), DEFAULT_THRESHOLDS, now + 2 * D).length === 0);

// ---- settings
const set = (x: object) => ({ type: 'WEATHER_FEED_SET', ...x });
ok('on by default, not commercial, IMD thresholds', (() => {
  const s = projectFeed([]);
  return s.on && !s.commercial && s.thresholds.yellowMm === 64.5 && s.thresholds.redMm === 204.5;
})());
ok('an admin switches it off', !projectFeed([set({ on: false })]).on && feedOff(projectFeed([set({ on: false })])) === 'Switched off by an admin.');
ok('commercial use stops it and says why', /non-commercial use only/.test(feedOff(projectFeed([set({ commercial: true })]))!));
ok('thresholds change, but only in order', projectFeed([set({ thresholds: { yellowMm: 50 } })]).thresholds.yellowMm === 50 && projectFeed([set({ thresholds: { yellowMm: 500 } })]).thresholds.yellowMm === 64.5);
ok('switches and fetch records are admin-only', !allows('contributor', 'WEATHER_FEED_SET') && !allows('contributor', 'WEATHER_FEED_RUN') && allows('admin', 'WEATHER_FEED_SET'));

// ---- pace and cap
ok('a fetch is due with none on record', fetchDue([], now).go && fetchDue([], now).allowance === DEFAULT_POLICY.maxPoints);
ok('not again within 3 hours', !fetchDue([{ at: now - 2 * H, locations: 10 }], now).go);
ok('due after 3 hours', fetchDue([{ at: now - 3 * H, locations: 10 }], now).go);
// seven fetches in the last 24 hours (the last one 3 hours ago), and one older that no longer counts
const many = Array.from({ length: 8 }, (_, i) => ({ at: now - (i + 1) * 3 * H - 1, locations: 270 }));
ok('the daily cap counts each fetch once, even when every team logged it', fetchDue([...many, ...many], now).allowance === 2000 - 7 * 270, String(fetchDue([...many, ...many], now).allowance));
const full = Array.from({ length: 7 }, (_, i) => ({ at: now - (i + 1) * 3 * H - 1, locations: 300 }));
ok('the daily cap stops the fetch with a note', !fetchDue(full, now).go && /daily cap of 2000/.test(fetchDue(full, now).note!));

// ---- points
const places = [
  { id: 'BHW', name: 'Bhiwandi', lat: 19.3, lon: 73.06 },
  { id: 'BHW2', name: 'Bhiwandi annex', lat: 19.31, lon: 73.07 }, // same cell
  { id: 'X', name: 'No coordinates' },
];
const loc = (id: string) => ({ A: { id: 'A', name: 'Mumbai', lat: 19.08, lon: 72.88 }, B: { id: 'B', name: 'Delhi', lat: 28.61, lon: 77.21 }, P: { id: 'P', name: 'Pune', lat: 18.52, lon: 73.86 } })[id];
const pts = feedPoints({ places, legs: [{ from: 'A', to: 'B', mode: 'road' }, { from: 'A', to: 'P', mode: 'ocean' }], loc });
ok('one point per grid cell; places without coordinates skipped', pts.filter((p) => p.name.startsWith('Bhiwandi')).length === 1 && !pts.some((p) => p.name === 'No coordinates'));
const road = pts.filter((p) => p.name.startsWith('the road between Mumbai and Delhi'));
ok('a road leg is sampled about every 100 km', road.length >= 9 && road.length <= 12, `${road.length} points on ~1,150 km`);
ok('a sea leg gives its ends only', pts.some((p) => p.name === 'Pune') && !pts.some((p) => p.name.includes('Mumbai and Pune')));
const lats = new URL(forecastUrl(pts)).searchParams.get('latitude')!.split(',').map(Number);
ok('only rounded coordinates are sent', !/Bhiwandi|Mumbai|Delhi/.test(forecastUrl(pts)) && lats.every((x) => Math.abs(x / 0.2 - Math.round(x / 0.2)) < 1e-6), forecastUrl(pts).slice(0, 120));
ok('at most the limit of points', feedPoints({ places, legs: [{ from: 'A', to: 'B', mode: 'road' }], loc }, 3).length === 3);

// ---- the worker pass, against a stub
type Stub = { calls: string[]; get: typeof fetch };
const stub = (rain: (lat: number) => number, status = 200): Stub => {
  const calls: string[] = [];
  const get = (async (url: string) => {
    calls.push(url);
    if (status !== 200) return new Response(JSON.stringify({ error: true, reason: 'Daily API request limit exceeded. Please try again tomorrow.' }), { status });
    const lats = new URL(url).searchParams.get('latitude')!.split(',').map(Number);
    const body = lats.map((lat) => ({ latitude: lat, utc_offset_seconds: 19800, timezone: 'Asia/Kolkata', daily_units: { time: 'unixtime', precipitation_sum: 'mm' }, daily: { time: [0, 1, 2].map((i) => day0 + i * 86400), precipitation_sum: [0, rain(lat), 0] } }));
    return new Response(JSON.stringify(lats.length === 1 ? body[0] : body), { status: 200 });
  }) as typeof fetch;
  return { calls, get };
};
const store = () => {
  const log = new Map<string, KernelEvent[]>();
  return { log, insertEvents: async (team: string, evs: KernelEvent[]) => void log.set(team, [...(log.get(team) ?? []), ...evs]) };
};
const team = (events: KernelEvent[] = [], points = pts): TeamWeather => ({ settings: projectFeed(events), points, existing: [...projectWeather(events).values()].filter((w) => w.via === FEED_ID) as WarningEntry[] });
const wet = (lat: number) => (lat > 25 ? 150 : 5); // very heavy rain on the northern half of the road only

const s1 = store();
const g1 = stub(wet);
const r1 = await weatherPass(s1, { get: g1.get }, new Map([['t1', team()]]), { now, left: 60_000 });
const ev1 = s1.log.get('t1') ?? [];
const warn1 = ev1.filter((e) => e.type === 'WEATHER_WARNING_SET');
ok('warnings over the threshold are written, none under it', warn1.length > 0 && warn1.every((e) => (e as any).warning.area.lat > 25 && (e as any).warning.level === 'orange'), `${warn1.length} warnings`);
ok('they come from the feed and are live', warn1.every((e) => (e as any).via === FEED_ID && e.ws === 'live'));
ok('the fetch is recorded with its locations', ev1.some((e) => e.type === 'WEATHER_FEED_RUN' && (e as any).locations === pts.length) && r1.fetched && /locations/.test(r1.note), r1.note);
ok('one request for up to 50 locations', g1.calls.length === Math.ceil(pts.length / 50));

const after = [...ev1].sort((a, b) => a.recordedAt - b.recordedAt);
const g2 = stub(wet);
const r2 = await weatherPass(store(), { get: g2.get }, new Map([['t1', team(after)]]), { now: now + 2 * H, left: 60_000 });
ok('a second run within 3 hours makes no call', g2.calls.length === 0 && !r2.fetched && /every 3 h/.test(r2.note), r2.note);

const g3 = stub(() => 5);
const s3 = store();
await weatherPass(s3, { get: g3.get }, new Map([['t1', team(after)]]), { now: now + 3 * H, left: 60_000 });
const off3 = (s3.log.get('t1') ?? []).filter((e) => e.type === 'WEATHER_WARNING_SET' && (e as any).removed);
ok('a re-fetch with less rain withdraws the warnings', off3.length === warn1.length, `${off3.length} of ${warn1.length}`);

const g4 = stub(wet, 429);
const s4 = store();
const r4 = await weatherPass(s4, { get: g4.get }, new Map([['t1', team(after)]]), { now: now + 3 * H, left: 60_000 });
ok('a limit answer stops the pass with a note', g4.calls.length === 1 && /limit is reached/.test(r4.note), r4.note);
ok('and withdraws nothing it did not fetch', !(s4.log.get('t1') ?? []).some((e) => (e as any).removed));
ok('the refused fetch still counts against the cap', (s4.log.get('t1') ?? []).some((e) => e.type === 'WEATHER_FEED_RUN'));

const g5 = stub(wet);
const r5 = await weatherPass(store(), { get: g5.get }, new Map([['t1', team([set({ on: false }) as any])]]), { now, left: 60_000 });
ok('switched off, no call', g5.calls.length === 0 && /Switched off/.test(r5.note));
const g6 = stub(wet);
const r6 = await weatherPass(store(), { get: g6.get }, new Map([['t1', team([set({ commercial: true }) as any])]]), { now, left: 60_000 });
ok('commercial use on, no call', g6.calls.length === 0 && /non-commercial/.test(r6.note));
const g7 = stub(wet);
const r7 = await weatherPass(store(), { get: g7.get }, new Map([['t1', team([], [])]]), { now, left: 60_000 });
ok('nothing to fetch for, no call', g7.calls.length === 0 && /no sites/.test(r7.note));

// two teams share one fetch; a team that switched off gets nothing
const g8 = stub(wet);
const s8 = store();
await weatherPass(s8, { get: g8.get }, new Map([['a', team()], ['b', team()], ['c', team([set({ on: false }) as any])]]), { now, left: 60_000 });
ok('two teams share one fetch', g8.calls.length === Math.ceil(pts.length / 50) && (s8.log.get('a') ?? []).length > 0 && (s8.log.get('b') ?? []).length === (s8.log.get('a') ?? []).length);
ok('a team that switched off gets nothing', !s8.log.has('c'));

// a manual warning is never withdrawn by the feed
const manual = { ...warn1[0], via: 'typed in', by: 'u', at: now, ...(warn1[0] as any).warning } as WarningEntry;
ok('the feed never withdraws a warning it did not write', withdrawn([manual], new Set(pts.map((p) => p.key)), new Set(), now).length === 0);
done();
