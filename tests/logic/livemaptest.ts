// The live map (#845): each open shipment is moving, waiting, not started, unconfirmed or unplaced, exactly once; a
// fresh GPS ping beats the estimate and a stale one does not; estimates sit on the line the map draws; filters,
// counts, lanes and site markers add up.
import { ok, done } from './_ok';
import { PING_FRESH_H, alongPath, boundsOf, byAttention, groupSites, journeyLines, linesGeoJSON, liveCounts, liveLanes, liveShip, liveShips, matches, shipsGeoJSON, siteCounts, siteLoad, DUE_H } from '../../src/kernel/livemap';
import { LOC } from '../../src/kernel/ref';
import { alertsAt, heatLanes, AHEAD_MAX_D } from '../../src/kernel/livemap';
import type { LaneHeat } from '../../src/kernel/laneheat';
import { alertBounds, alertsGeoJSON, areaRing, liveAlerts } from '../../src/kernel/livemap';
import { distKm, practiceWarning, weatherView, type WarningEntry } from '../../src/kernel/weather';
import type { Incident } from '../../src/kernel/radar';
import type { Mode, ShipmentState } from '../../src/kernel/types';

const H = 36e5;
const NOW = 1_790_000_000_000;
let n = 0;
/** legs: [from, to, mode, starts h from now, ends h from now] */
const ship = (legs: [string, string, Mode, number, number][], x: Partial<ShipmentState> = {}): ShipmentState => {
  const id = `s${++n}`;
  const cur = legs.findIndex((l) => l[4] > 0);
  return {
    id,
    plan: { ref: `REF-${id}`, clientId: 'C1', origin: legs[0][0], destination: legs[legs.length - 1][1] },
    legs: legs.map(([from, to, mode, a, b], i) => ({
      seq: i, from, to, mode, status: 'active',
      milestones: [
        { code: 'DEPARTED', plannedAt: NOW + a * H, locationId: from, ...(a <= 0 ? { act: NOW + a * H } : {}) },
        { code: 'ARRIVED', plannedAt: NOW + b * H, locationId: to, ...(b <= 0 ? { act: NOW + b * H } : {}) },
      ],
    })),
    modes: legs.map((l) => l[2]), currentLeg: cur < 0 ? legs.length - 1 : cur, plannedEta: NOW, predictedEta: NOW, driftH: 0,
    ...x,
  } as unknown as ShipmentState;
};
const none = new Set<string>();

// ---- where each shipment is ----
const sea = ship([['INNSA', 'NLRTM', 'ocean', -100, 100]]);
const atSea = liveShip(sea, NOW, none)!;
ok('a ship between its ports is moving, at an estimated position', atSea.place === 'moving' && atSea.basis === 'estimate' && !!atSea.at, JSON.stringify(atSea));
const waiting = liveShip(ship([['PNQ', 'INNSA', 'road', -20, -10], ['INNSA', 'NLRTM', 'ocean', 10, 300]]), NOW, none)!;
ok('between two legs it waits at the handover site, with no dot', waiting.place === 'waiting' && waiting.site === 'INNSA' && !waiting.at, JSON.stringify(waiting));
ok('before its first step it has not started', liveShip(ship([['DEL', 'JFK', 'air', 5, 20]]), NOW, none)!.place === 'notStarted');
ok('past its last expected step with no delivery it is unconfirmed, not placed', liveShip(ship([['DEL', 'JFK', 'air', -20, -5]]), NOW, none)!.place === 'unconfirmed');
ok('a leg to a place no longer listed is unplaced, and nothing throws (#452)', liveShip(ship([['PNQ', 'NOWHERE', 'road', -5, 5]]), NOW, none)!.place === 'unplaced');
ok('a delivered shipment is not on the map', liveShip(ship([['DEL', 'JFK', 'air', -20, -5]], { actualDelivery: NOW - H }), NOW, none) === null);

// ---- GPS and estimates ----
const truck = (ago: number) => ship([['PNQ', 'INNSA', 'road', -4, 4]], { position: { lat: 18.8, lon: 73.3, at: NOW - ago * H } });
const fresh = liveShip(truck(1), NOW, none)!;
ok('a truck with a fresh ping is where the ping says, marked GPS', fresh.basis === 'gps' && fresh.at![0] === 73.3 && fresh.pingAt === NOW - H);
const road = { 'PNQ>INNSA|road': [[73.8, 18.62], [73.8, 19.0], [72.95, 18.95]] as [number, number][] };
const stale = liveShip(truck(PING_FRESH_H + 1), NOW, none, road)!;
ok('a stale ping is not used: the position is an estimate', stale.basis === 'estimate' && stale.at![0] !== 73.3);
const mid = alongPath(road['PNQ>INNSA|road'], 0.5);
ok('an estimate on a road leg sits on the road drawn, by distance', Math.abs(stale.at![0] - mid[0]) < 1e-6 && Math.abs(stale.at![1] - mid[1]) < 1e-6, `${stale.at} ${mid}`);
ok('a line is followed from end to end', alongPath(road['PNQ>INNSA|road'], 0)[0] === 73.8 && Math.abs(alongPath(road['PNQ>INNSA|road'], 1)[0] - 72.95) < 1e-9);
const later = ship([['PNQ', 'INNSA', 'road', -4, 4]], { position: { lat: 18.8, lon: 73.3, at: NOW + H } });
ok('a ping from after the moment shown is not used', liveShip(later, NOW, none)!.basis === 'estimate');

// ---- tone, filters, counts ----
const late = ship([['DEL', 'JFK', 'air', -5, 5]], { driftH: 500 });
const both = ship([['DEL', 'JFK', 'air', -5, 5]], { driftH: 400 });
const all = [sea, late, both, ship([['BHW', 'BHW', 'warehouse', -5, 5]]), ship([['DEL', 'JFK', 'air', 5, 20]]), ship([['PNQ', 'NOWHERE', 'road', -5, 5]])];
const xs = liveShips(all, NOW, new Set([both.id]));
const c = liveCounts(xs);
ok('every open shipment is counted once by place', c.total === all.length && Object.values(c.place).reduce((a, b) => a + b) === c.total, JSON.stringify(c));
ok('late with an open exception counts as both, and on plan is neither', c.state.exception === 1 && c.state.late === 2 && c.state.ok === c.total - 2, JSON.stringify(c.state));
ok('an open exception outranks late', xs.find((x) => x.id === both.id)!.tone === 'exception' && xs.find((x) => x.id === late.id)!.tone === 'late');
ok('attention order: exception, late, then on plan', [...xs].sort(byAttention).slice(0, 3).map((x) => x.tone).join() === 'exception,late,ok');
ok('filters combine', xs.filter((x) => matches(x, { mode: 'air', tone: 'late' })).length === 2 && xs.filter((x) => matches(x, { clientId: 'other' })).length === 0 && xs.filter((x) => matches(x, { site: 'BHW' })).length === 1);

// ---- what is drawn ----
const pts = shipsGeoJSON(xs).features;
ok('only moving shipments are dots, the worst drawn last', pts.length === c.place.moving && pts[pts.length - 1].properties.tone === 'exception');
const lanes = liveLanes(xs);
ok('one line per lane in use, busiest first, its counts adding up to the dots', lanes.length === 2 && lanes[0].n === 2 && lanes.reduce((a, l) => a + l.n, 0) === pts.length && linesGeoJSON(lanes).features.length === 2);
ok('a journey is every leg that goes somewhere, along the road where there is one', (() => {
  const j = journeyLines(ship([['PNQ', 'INNSA', 'road', -9, -8], ['INNSA', 'INNSA', 'warehouse', -8, -7], ['INNSA', 'NLRTM', 'ocean', -5, 90], ['NLRTM', 'NOWHERE', 'road', 91, 95]]), road);
  return j.length === 2 && j[0].path === road['PNQ>INNSA|road'];
})());

// ---- site markers ----
const sites = siteCounts(liveShips([...Array(3)].map(() => ship([['BHW', 'BHW', 'warehouse', -5, 5]])).concat(ship([['INNSA', 'INNSA', 'warehouse', -5, 5]], { driftH: 900 })), NOW, none));
ok('waiting shipments are counted at their site with the worst state', sites[0].id === 'BHW' && sites[0].n === 3 && sites[1].tone === 'late', JSON.stringify(sites));
const far = groupSites(sites, (lon, lat) => ({ x: lon * 2, y: lat * 2 }));
const near = groupSites(sites, (lon, lat) => ({ x: lon * 2000, y: lat * 2000 }));
ok('zoomed out, neighbours share one marker that keeps the total and the worst state', far.length === 1 && far[0].n === 4 && far[0].tone === 'late' && far[0].sites.length === 2);
ok('zoomed in, each site has its own', near.length === 2);
ok('bounds take in every point, and none for none', boundsOf([[10, 5], [20, -5]], 1)!.join() === '9,-6,21,6' && boundsOf([]) === null);

// ---- one site ----
const book = [
  ship([['BHW', 'BHW', 'warehouse', -5, 5]]),
  ship([['PNQ', 'BHW', 'road', -4, 6]]),
  ship([['PNQ', 'BHW', 'road', 1, 3]]),
  ship([['PNQ', 'BHW', 'road', -4, DUE_H + 10]]),
  ship([['PNQ', 'BHW', 'road', -9, -6], ['BHW', 'GGN', 'road', -5, 9]]),
];
const load = siteLoad(liveShips(book, NOW, none), (id) => book.find((s) => s.id === id), 'BHW', NOW);
ok('a site lists what waits there', load.here.length === 1 && load.here[0].id === book[0].id);
ok('and what arrives within two days, soonest first: not what has already called there, nor what comes later', load.due.map((d) => d.x.id).join() === [book[2].id, book[1].id].join(), JSON.stringify(load.due.map((d) => (d.at - NOW) / H)));
const slipped = { ...book[1], predictedEta: NOW + 10 * H } as typeof book[1];
ok('a known delay moves the expected arrival', siteLoad(liveShips([slipped], NOW, none), () => slipped, 'BHW', NOW).due[0].at === NOW + 16 * H);
ok('a site in use with nothing waiting is kept at zero', siteCounts([], ['BHW', 'NOWHERE']).map((s) => `${s.id}${s.n}`).join() === 'BHW0');
// ---- disruptions and weather (#848) ----
const inc = (x: Partial<Incident>) => ({ id: 'inc1', kind: 'port', title: 'Port congestion at Rotterdam', excessH: 30.4, locs: ['NLRTM'], affected: [{ sid: 'b', dueAt: NOW + 9 * H }, { sid: 'a', dueAt: NOW + 2 * H }], ...x }) as unknown as Incident;
const rain = { ...practiceWarning(NOW), by: 'u', recordedAt: NOW } as unknown as WarningEntry;
const away = { ...rain, id: 'far', places: [], area: { lat: -60, lon: -120, km: 100 } } as WarningEntry;
const pune = ship([['PNQ', 'INNSA', 'road', 30, 40]]);
const { alerts, idle } = liveAlerts([inc({})], weatherView([rain, away], [], [pune], NOW), () => false);
ok('the radar and the weather are separate entries, the radar first', alerts.map((a) => a.kind).join() === 'radar,weather', alerts.map((a) => a.kind).join());
ok('one is called measured and the other a warning', /^Measured: 30 h over normal$/.test(alerts[0].detail) && /^Warning: /.test(alerts[1].detail), alerts.map((a) => a.detail).join(' | '));
ok('shipments heading in are listed soonest first', alerts[0].due.map((d) => d.sid).join() === 'a,b' && alerts[1].due.map((d) => d.sid).join() === pune.id);
ok('a warning that touches nothing of ours is counted, not drawn', idle === 1 && !alerts.some((a) => a.id === 'far'));
const carrier = liveAlerts([inc({ kind: 'carrier' })], [], () => false).alerts[0];
ok('a carrier is not a place: listed, with nothing on the map', carrier.sites.length === 0 && alertsGeoJSON([carrier]).features.length === 0 && alertBounds(carrier) === null);
ok('a place gone from the catalogue is not ringed (#452)', liveAlerts([inc({ locs: ['NOWHERE'] })], [], () => false).alerts[0].sites.length === 0);
const area = { lat: 60, lon: 20, km: 300 };
const ring = areaRing(area);
ok('an area is a closed ring, every point the stated distance from its centre', ring.length === 65 && ring[0].join() === ring[64].join() && ring.every(([lon, lat]) => Math.abs(distKm(area.lat, area.lon, lat, lon) - 300) < 2), String(distKm(area.lat, area.lon, ring[16][1], ring[16][0])));
ok('a warning with an area is drawn as the area, one with places as rings', alertsGeoJSON([{ ...alerts[1], area, sites: [] }]).features.map((f) => f.geometry.type).join() === 'Polygon' && alertsGeoJSON([alerts[1]]).features.every((f) => f.geometry.type === 'Point'));

const wide = { ...alerts[1], area: { lat: LOC.PNQ.lat, lon: LOC.PNQ.lon, km: 50 }, sites: ['PNQ', 'INMAA'] };
ok('a named place outside the drawn area is ringed too, one inside it is not', alertsGeoJSON([wide]).features.map((f) => f.geometry.type).join() === 'Polygon,Point');
ok('and picking that warning shows both', alertBounds(wide)![1][0] > LOC.INMAA.lon && alertBounds(wide)![0][0] < LOC.PNQ.lon);
ok('ahead, a warning is drawn only while it holds; the radar stays', alertsAt(alerts, rain.from + H).length === 2 && alertsAt(alerts, rain.to).map((a) => a.kind).join() === 'radar' && alertsAt(alerts, rain.from - 1).map((a) => a.kind).join() === 'radar');

// ---- looking ahead, and lanes by a measure (#849) ----
const D = 24 * H;
const trip = ship([['PNQ', 'INNSA', 'road', -5, 5], ['INNSA', 'NLRTM', 'ocean', 30, 100]], { currentLeg: 0, position: { lat: 18.7, lon: 73.4, at: NOW - H } } as unknown as Partial<ShipmentState>);
const then = (d: number) => liveShip(trip, NOW + d * D, none)!;
ok('now it is on the road, by its ping', then(0).basis === 'gps');
ok('a day ahead it is expected to wait at the port, and the ping says nothing of that', then(1).place === 'waiting' && then(1).site === 'INNSA' && then(1).basis === undefined, JSON.stringify(then(1)));
ok('two days ahead it is expected at sea, as an estimate', then(2).place === 'moving' && then(2).mode === 'ocean' && then(2).basis === 'estimate');
ok('a week ahead it is due', then(AHEAD_MAX_D).place === 'unconfirmed');
const two = liveLanes([atSea, liveShip(ship([['SGSIN', 'INMAA', 'ocean', -10, 20]]), NOW, none)!]);
const hl = heatLanes(two, [{ key: 'SGSIN>INMAA|ocean', cell: { value: 9, n: 5 }, sids: ['a', 'b', 'c'], step: 4 }] as unknown as LaneHeat[]);
ok('the measured lane comes first with its step; one with no history has none', hl.length === 2 && hl[0].key === 'SGSIN>INMAA|ocean' && hl[0].step === 4 && hl[0].done === 3 && hl[1].step === null && hl[1].done === 0, JSON.stringify(hl.map((l) => [l.key, l.step])));
const ties = [{ key: 'SGSIN>INMAA|ocean', cell: { value: 24, n: 5 }, sids: ['a', 'b', 'c'], step: 4 }, { key: 'INNSA>NLRTM|ocean', cell: { value: 28, n: 5 }, sids: ['a', 'b', 'c'], step: 4 }] as unknown as LaneHeat[];
ok('within a colour the worse value comes first, whichever way the measure is better', heatLanes(two, ties)[0].cell!.value === 28 && heatLanes(two, ties, false)[0].cell!.value === 24);
ok('the opposite direction is another lane', heatLanes(liveLanes([atSea]), [{ key: 'NLRTM>INNSA|ocean', cell: { value: 1, n: 5 }, sids: ['a'], step: 2 }] as unknown as LaneHeat[])[0].step === null);
ok('a lane drawn without a measure carries step -1, never the best colour', linesGeoJSON(hl).features.map((f) => f.properties.step).join() === '4,-1');

done();
