// Uncovered stable exports of learndisruption, roads and openmeteo (#1144), tested directly on sample /
// simulated inputs only. No live network: loadRoads/roadsFor are exercised only on paths that fetch nothing
// (unknown region, place in no region), and the forecast below is a made-up sample, not a fetched one.
import { ok, done } from './_ok';
import {
  DISRUPTION_DELAY_EVENT_FAMILY,
  DISRUPTION_KIND_LABEL,
  disruptionDelayEventId,
  learnedForEffect,
  learnedKey,
  monthName,
  type AdoptedDelay,
  type DisruptionDelayEvent,
  type LearnedDelay,
  type LegDelayObs,
} from '../../src/kernel/learndisruption';
import {
  CLASS_NAMES,
  ROUTE_KMH,
  SNAP_KM,
  fallback,
  loadRoads,
  nearestJunction,
  roadsFor,
  straightKm,
  type RoadGraph,
  type RoadMeta,
  type RoadRoute,
} from '../../src/kernel/roads';
import {
  AREA_KM,
  CREDIT,
  DEFAULT_THRESHOLDS,
  FEED_ID,
  FEED_NAME,
  FORECAST_DAYS,
  GRID_DEG,
  ROAD_STEP_KM,
  SOURCE_TEXT,
  WEATHER_FEED_EVENT_FAMILY,
  feedWarningId,
  forecastWarnings,
  fromFeed,
  pointOfWarning,
  type DailyForecast,
  type FeedEvent,
  type FeedPolicy,
  type FeedSettings,
  type FeedThresholds,
} from '../../src/kernel/openmeteo';

// ---------- learndisruption ----------
ok('every disruption kind has a plain label', Object.keys(DISRUPTION_KIND_LABEL).length === 6 && DISRUPTION_KIND_LABEL.PORT_CONGESTION === 'port congestion' && DISRUPTION_KIND_LABEL.WEATHER === 'weather' && DISRUPTION_KIND_LABEL.CUSTOMS_HOLD === 'a customs hold');
ok('month names, and out-of-range months said as numbers', monthName(1) === 'January' && monthName(7) === 'July' && monthName(12) === 'December' && monthName(0) === 'month 0' && monthName(13) === 'month 13');
ok('learned key: lane wins over place, mode and month included', learnedKey({ kind: 'WEATHER', lane: 'A>B', place: 'A', mode: 'road', month: 7 }) === 'WEATHER|A>B|road|7');
ok('learned key: place without mode leaves the mode slot empty', learnedKey({ kind: 'PORT_CONGESTION', place: 'INNSA', month: 1 }) === 'PORT_CONGESTION|INNSA||1');
ok('learned key differs by month', learnedKey({ kind: 'WEATHER', lane: 'A>B', month: 7 }) !== learnedKey({ kind: 'WEATHER', lane: 'A>B', month: 8 }));
const eid = disruptionDelayEventId('DISRUPTION_DELAY_ADOPTED', 'WEATHER|A>B|road|7', 1234);
ok('adoption event id is deterministic and namespaced', eid === disruptionDelayEventId('DISRUPTION_DELAY_ADOPTED', 'WEATHER|A>B|road|7', 1234) && eid.startsWith('evt_disruption-delay_'));
ok('adoption event id differs by kind and by time', eid !== disruptionDelayEventId('DISRUPTION_DELAY_RETIRED', 'WEATHER|A>B|road|7', 1234) && eid !== disruptionDelayEventId('DISRUPTION_DELAY_ADOPTED', 'WEATHER|A>B|road|7', 1235));
ok('both disruption-delay events map to the automation family', DISRUPTION_DELAY_EVENT_FAMILY.DISRUPTION_DELAY_ADOPTED === 'automation' && DISRUPTION_DELAY_EVENT_FAMILY.DISRUPTION_DELAY_RETIRED === 'automation' && Object.keys(DISRUPTION_DELAY_EVENT_FAMILY).length === 2);

const start = Date.UTC(2026, 6, 10, 4, 30); // 10 July, India time
const noAdopted = new Map<string, AdoptedDelay>();
const port = learnedForEffect([], noAdopted, { kind: 'port', loc: 'INNSA', start, end: start + 864e5, hours: 40 });
ok('a port effect with no history keeps the assumption, said as such', port.length === 1 && port[0].status === 'assumed' && port[0].source === 'assumption' && port[0].usedH === 40 && /Assumption kept/.test(port[0].text));
ok('a port effect learns from port congestion on ocean legs by default', port[0].query.kind === 'PORT_CONGESTION' && port[0].query.place === 'INNSA' && port[0].query.mode === 'ocean' && port[0].query.month === 7);
const portWeather = learnedForEffect([], noAdopted, { kind: 'port', loc: 'INNSA', start, end: start + 864e5, hours: 40 }, 'WEATHER');
ok('a port effect can learn from weather when the caller says so', portWeather[0].query.kind === 'WEATHER' && /assumed by weather kind and level/.test(portWeather[0].query.assumedText));
const customs = learnedForEffect([], noAdopted, { kind: 'customs', loc: 'INNSA', start, end: start + 864e5, hours: 24 });
ok('a customs effect learns from customs holds at that place', customs.length === 1 && customs[0].query.kind === 'CUSTOMS_HOLD' && customs[0].usedH === 24);
const roadlegs = learnedForEffect([], noAdopted, { kind: 'roadlegs', legs: ['A>B', 'C>D'], start, end: start + 864e5, factor: 0.5 });
ok('named road legs learn from weather on each lane, one figure per leg', roadlegs.length === 2 && roadlegs.every((l) => l.query.kind === 'WEATHER' && l.query.mode === 'road') && roadlegs[0].query.lane === 'A>B' && roadlegs[1].query.lane === 'C>D');
ok('a road-leg assumption is worded as a share longer', /taking 50% longer/.test(roadlegs[0].query.assumedText));
ok('effects with no history to learn from give no figure', learnedForEffect([], noAdopted, { kind: 'aircap', loc: 'VIDP', start, end: start + 864e5 }).length === 0 && learnedForEffect([], noAdopted, { kind: 'canal', a: ['IN'], b: ['NL'], start, end: start + 864e5, hours: 100 }).length === 0 && learnedForEffect([], noAdopted, { kind: 'road', country: 'IN', start, end: start + 864e5, factor: 0.5 }).length === 0 && learnedForEffect([], noAdopted, { kind: 'carrier', party: 'MAEU', start, end: start + 864e5, hours: 48 }).length === 0);
// an adoption made when there was enough history stands even with an empty history now
const adoptedKey = learnedKey({ kind: 'PORT_CONGESTION', place: 'INNSA', mode: 'ocean', month: 7 });
const adopted: AdoptedDelay = { key: adoptedKey, kind: 'PORT_CONGESTION', place: 'INNSA', mode: 'ocean', month: 7, learnedH: 42, lo: 30, hi: 55, exposedN: 12, unexposedN: 20, assumedH: 40, at: start, by: 'admin@example' };
const portAdopted = learnedForEffect([], new Map([[adoptedKey, adopted]]), { kind: 'port', loc: 'INNSA', start, end: start + 864e5, hours: 40 });
ok('an adopted learned delay is the figure used, and says so', portAdopted[0].source === 'learned-adopted' && portAdopted[0].usedH === 42 && /Learned delay in use: 42 h/.test(portAdopted[0].text));
const obs: LegDelayObs = { s: undefined as never, sid: 's1', legSeq: 1, mode: 'road', from: 'A', to: 'B', lane: 'A>B', month: 7, plannedStart: start, plannedH: 10, addedH: 2, kinds: ['WEATHER'] };
ok('a leg-delay observation carries lane, month and added hours', obs.lane === 'A>B' && obs.month === 7 && obs.addedH === 2);
const retired: DisruptionDelayEvent = { type: 'DISRUPTION_DELAY_RETIRED', key: adoptedKey, reason: 'sample' };
ok('a retirement event names the key it retires', retired.type === 'DISRUPTION_DELAY_RETIRED' && retired.key === adoptedKey);
const learnedSample: LearnedDelay = port[0];
ok('a learned-delay result states its counts', learnedSample.exposedN === 0 && learnedSample.unexposedN === 0 && learnedSample.real === false);

// ---------- roads (sample network only; nothing fetched) ----------
ok('road classes in speed order, with a routing speed each', CLASS_NAMES.join() === 'motorway,trunk,primary,secondary' && ROUTE_KMH.length === CLASS_NAMES.length && ROUTE_KMH.every((v, i) => i === 0 || v < ROUTE_KMH[i - 1]));
ok('snap distance is 25 km', SNAP_KM === 25);
const cellOf = (lat: number, lon: number) => Math.floor(lat * 2) * 10000 + Math.floor(lon * 2);
const nodes: [number, number][] = [[19, 72.5], [19, 73], [18.5, 73]];
const grid = new Map<number, number[]>();
nodes.forEach(([la, lo], k) => grid.set(cellOf(la, lo), [...(grid.get(cellOf(la, lo)) ?? []), k]));
const meta: RoadMeta = { source: 'sample', sourceDate: '2026-12-22', nodes: 3, edges: 2, km: 110 };
const graph: RoadGraph = { meta, lat: new Float64Array(nodes.map((n) => n[0])), lon: new Float64Array(nodes.map((n) => n[1])), off: new Int32Array([0, 1, 3, 4]), nbr: new Int32Array([1, 0, 2, 1]), metres: new Float32Array([52500, 52500, 55600, 55600]), cls: new Uint8Array([1, 1, 2, 2]), grid };
const atNode = nearestJunction(graph, { lat: 19, lon: 73 });
ok('nearest junction at a junction is that junction, 0 km away', atNode?.n === 1 && atNode.km === 0);
const nearNode = nearestJunction(graph, { lat: 19.05, lon: 72.5 });
ok('nearest junction near a node snaps to it within the snap distance', nearNode?.n === 0 && nearNode.km > 5 && nearNode.km <= SNAP_KM);
ok('a place far from every junction snaps to nothing', nearestJunction(graph, { lat: 25, lon: 80 }) === null);
const emptyGraph: RoadGraph = { meta: { placeholder: true }, lat: new Float64Array(0), lon: new Float64Array(0), off: new Int32Array([0]), nbr: new Int32Array(0), metres: new Float32Array(0), cls: new Uint8Array(0), grid: new Map() };
ok('an empty network has no junction to snap to', nearestJunction(emptyGraph, { lat: 19, lon: 73 }) === null);
const fb: RoadRoute = fallback({ lat: 19, lon: 72.5 }, { lat: 19, lon: 73.5 }, 'Estimated: sample');
ok('fallback is the straight line times 1.3, said not routed', !fb.routed && Math.abs(fb.km - straightKm({ lat: 19, lon: 72.5 }, { lat: 19, lon: 73.5 }) * 1.3) < 1e-9 && fb.note === 'Estimated: sample');
ok('fallback path is the two ends and all km are estimated', fb.path.length === 2 && fb.path[0].join() === '19,72.5' && fb.byClass.estimated === fb.km && Object.keys(fb.byClass).length === 1);
ok('fallback of a place to itself is 0 km', fallback({ lat: 19, lon: 73 }, { lat: 19, lon: 73 }, 'sample').km === 0);
// no-network paths only: an unknown region and a place in no region fetch nothing
ok('an unknown road region loads as null without fetching', (await loadRoads('no-such-region')) === null);
const noRegion = await roadsFor({ lat: 0, lon: -30, country: 'XX' });
ok('a place in no road region has no region and no graph', noRegion.region === null && noRegion.graph === null);

// ---------- openmeteo (sample forecast only; nothing fetched) ----------
ok('the feed is named with its non-commercial limit', FEED_ID === 'open-meteo' && /non-commercial use only/.test(FEED_NAME));
ok('credit text and link are the Open-Meteo credit', CREDIT.text === 'Weather data by Open-Meteo.com' && CREDIT.href === 'https://open-meteo.com/');
ok('the source text says forecast, not an official warning', SOURCE_TEXT === 'Open-Meteo forecast (not an official warning)');
ok('grid, road step, warning area and forecast days', GRID_DEG === 0.2 && ROAD_STEP_KM === 100 && AREA_KM === 30 && FORECAST_DAYS === 7);
const thresholds: FeedThresholds = { ...DEFAULT_THRESHOLDS };
ok('default thresholds rise yellow to red', thresholds.yellowMm < thresholds.orangeMm && thresholds.orangeMm < thresholds.redMm);
const policy: FeedPolicy = { everyH: 3, maxPerDay: 2000, maxPoints: 250 };
ok('a feed policy carries cadence, daily cap and fetch size', policy.everyH === 3 && policy.maxPerDay === 2000 && policy.maxPoints === 250);
const settings: FeedSettings = { on: true, commercial: false, thresholds, runs: [{ at: start, locations: 10 }] };
ok('feed settings carry switches, thresholds and runs', settings.on && !settings.commercial && settings.runs[0].locations === 10);
const feedEvent: FeedEvent = { type: 'WEATHER_FEED_RUN', at: start, locations: 10, note: 'sample' };
ok('a feed run event records when and how many locations', feedEvent.type === 'WEATHER_FEED_RUN' && feedEvent.locations === 10);
ok('both feed events map to the radar family', WEATHER_FEED_EVENT_FAMILY.WEATHER_FEED_RUN === 'radar' && WEATHER_FEED_EVENT_FAMILY.WEATHER_FEED_SET === 'radar' && Object.keys(WEATHER_FEED_EVENT_FAMILY).length === 2);
const dayStart = Date.UTC(2026, 11, 22);
const wid = feedWarningId('95:364', dayStart);
ok('a feed warning id is deterministic for cell and day', wid === feedWarningId('95:364', dayStart) && wid.startsWith('om-'));
ok('a feed warning id differs by day and by cell', wid !== feedWarningId('95:364', dayStart + 864e5) && wid !== feedWarningId('96:364', dayStart));
ok('the point hash reads back out of a feed warning id', pointOfWarning(wid) === wid.split('-')[1] && pointOfWarning(wid) !== null);
ok('a non-feed warning id has no point', pointOfWarning('manual-1') === null && pointOfWarning('') === null);
ok('fromFeed only for warnings via this feed', fromFeed({ via: FEED_ID }) && !fromFeed({ via: 'manual' }) && !fromFeed({}) && !fromFeed(null) && !fromFeed(undefined));
// a made-up sample forecast: one red day, marked as forecast-derived over the stated area
const sample: DailyForecast = { utc_offset_seconds: 19800, daily: { time: [dayStart / 1000], precipitation_sum: [210] } };
const warnings = forecastWarnings({ key: '95:364', lat: 19, lon: 72.8, name: 'Sample place' }, sample, thresholds, dayStart);
ok('a sample red day becomes one forecast warning over the stated area', warnings.length === 1 && warnings[0].level === 'red' && warnings[0].area?.km === AREA_KM && warnings[0].id === wid);
ok('the sample warning source states the forecast basis and mm', warnings[0].source.startsWith(SOURCE_TEXT) && /210 mm \(extremely heavy\)/.test(warnings[0].source));

done();
