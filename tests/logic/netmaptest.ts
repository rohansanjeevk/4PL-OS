// The flat map of the network (#316): sites from the location catalogue, distinct lanes from shipments' legs,
// counts of tracked and wider-network journeys, paths in range with no jump across the date line, the GeoJSON the
// map draws, and a basemap that needs no outside file.
import { ok, done } from './_ok';
import { networkMap, lanesGeoJSON, sitesGeoJSON, mapBounds, lanePath, toLonLat, unwrap, siteCloseUp, CLOSE_LONE_HALF } from '../../src/kernel/netmap';
import { toV } from '../../src/kernel/geo';
import { LOCATIONS } from '../../src/kernel/ref';
import { BASEMAP } from '../../src/assets/basemap';
import type { Mode, ShipmentState } from '../../src/kernel/types';

const ship = (legs: [string, string, Mode][], delivered = false) =>
  ({ legs: legs.map(([from, to, mode], i) => ({ seq: i, from, to, mode, milestones: [] })), actualDelivery: delivered ? 1 : undefined }) as unknown as ShipmentState;

// ---- coordinates ----
const [lon, lat] = toLonLat(toV(18.95, 72.95));
ok('a point on the globe comes back as the same longitude and latitude', Math.abs(lon - 72.95) < 0.01 && Math.abs(lat - 18.95) < 0.01, `${lon}, ${lat}`);
const u = unwrap([[170, 0], [-175, 1], [-160, 2]]);
ok('a line across the date line keeps going east instead of jumping back', u[1][0] === 185 && u[2][0] === 200, JSON.stringify(u));

// ---- an empty network ----
const empty = networkMap([], null);
ok('with no shipments every catalogue location is a site and there are no lanes', empty.sites.length === LOCATIONS.length && empty.lanes.length === 0 && !empty.widerIncluded);
ok('with no traffic the map frames every site', mapBounds(empty)[0][0] < 0 && mapBounds(empty)[1][0] > 100);

// ---- lanes ----
const tracked = [
  ship([['PNQ', 'INNSA', 'road'], ['INNSA', 'INNSA', 'warehouse'], ['INNSA', 'NLRTM', 'ocean'], ['NLRTM', 'DUS', 'road']]),
  ship([['PNQ', 'INNSA', 'road'], ['INNSA', 'NLRTM', 'ocean'], ['NLRTM', 'DUS', 'road']], true),
  ship([['DEL', 'JFK', 'air']]),
  ship([['PNQ', 'NOWHERE', 'road']]),
];
const m = networkMap(tracked, null);
ok('one lane per distinct leg; warehouse legs and unknown places are left out', m.lanes.length === 4, m.lanes.map((l) => l.key).join(', '));
const sea = m.lanes.find((l) => l.key === 'INNSA>NLRTM|ocean')!;
ok('a lane counts the shipments on it, and those not yet delivered', sea.tracked === 2 && sea.inFlight === 1 && sea.wider === 0);
ok('the busiest lanes come first', m.lanes[0].tracked >= m.lanes[m.lanes.length - 1].tracked);
const pnq = m.sites.find((s) => s.id === 'PNQ')!;
ok('a site counts each shipment that touches it once, through legs the map can draw', pnq.tracked === 2 && pnq.inFlight === 1, `${pnq.tracked}, ${pnq.inFlight}`);
ok('a site no shipment uses is still on the map, with nothing counted', m.sites.find((s) => s.id === 'SGSIN')!.tracked === 0);

// ---- paths ----
const path = sea.path;
ok('a sea lane starts at its origin port and ends at its destination', Math.abs(path[0][0] - 72.95) < 0.5 && Math.abs(path[path.length - 1][0] - 4.14) < 0.5);
ok('a sea lane follows the straits: it passes the Suez Canal, not across Arabia', path.some(([x, y]) => Math.abs(x - 32.5) < 1 && Math.abs(y - 30.5) < 1.5));
const all = m.lanes.flatMap((l) => l.path);
ok('every point is a valid latitude', all.every(([, y]) => y >= -90 && y <= 90));
ok('no step along a lane jumps more than 180 degrees of longitude', m.lanes.every((l) => l.path.every((p, i) => i === 0 || Math.abs(p[0] - l.path[i - 1][0]) <= 180)));
ok('a long lane is thinned to a few hundred points', m.lanes.every((l) => l.path.length <= 260 && l.path.length >= 2));
ok('the same lane always has the same path', JSON.stringify(lanePath('INNSA', 'NLRTM', 'ocean')) === JSON.stringify(path));

// ---- the wider network ----
const w = networkMap(tracked, [ship([['INNSA', 'NLRTM', 'ocean']]), ship([['SGSIN', 'INMAA', 'ocean']])]);
ok('the wider network adds its journeys apart from the tracked ones', w.widerIncluded && w.lanes.find((l) => l.key === 'INNSA>NLRTM|ocean')!.wider === 1 && w.lanes.find((l) => l.key === 'INNSA>NLRTM|ocean')!.tracked === 2);
ok('a lane only the wider network uses still shows, with no tracked shipments', w.lanes.find((l) => l.key === 'SGSIN>INMAA|ocean')!.tracked === 0);

// ---- GeoJSON ----
const lg = lanesGeoJSON(w);
ok('each lane is a line feature with its mode and weight', lg.features.length === w.lanes.length && lg.features.every((f) => f.geometry.type === 'LineString' && f.properties.weight === f.properties.tracked + f.properties.wider));
const sg = sitesGeoJSON(w);
ok('each site is a point, marked used when a shipment touches it', sg.features.length === w.sites.length && sg.features.find((f) => f.id === 'PNQ')!.properties.used === 1 && sg.features.find((f) => f.id === 'CNSHA')!.properties.used === 0);
const [[west, south], [east, north]] = mapBounds(m);
ok('the map frames the sites in use and their lanes', west < 4 && east > 77 && south < 19 && north > 52 && west > -90, JSON.stringify(mapBounds(m)));

// ---- a site close up (#333) ----
// timed shipments: each leg departs at its first milestone and arrives at its last (hours from 0)
const H = 36e5;
const timed = (id: string, legs: [string, string, Mode, number, number][], delivered?: number) =>
  ({
    id,
    plannedEta: 0,
    predictedEta: 0,
    actualDelivery: delivered,
    legs: legs.map(([from, to, mode, dep, arr], i) => ({ seq: i, from, to, mode, milestones: [{ locationId: from, plannedAt: dep * H }, { locationId: to, plannedAt: arr * H }] })),
  }) as unknown as ShipmentState;
const live = [
  timed('S-wait', [['PNQ', 'INNSA', 'road', 0, 10], ['INNSA', 'NLRTM', 'ocean', 30, 500]]), // at INNSA at hour 20
  timed('S-road', [['PNQ', 'INNSA', 'road', 15, 25], ['INNSA', 'NLRTM', 'ocean', 40, 500]]), // on the road to INNSA
  timed('S-sea', [['PNQ', 'INNSA', 'road', 0, 5], ['INNSA', 'NLRTM', 'ocean', 6, 500]]), // already at sea
  timed('S-done', [['PNQ', 'INNSA', 'road', 0, 5], ['INNSA', 'NLRTM', 'ocean', 6, 15]], 15 * H),
  timed('S-air', [['DEL', 'JFK', 'air', 0, 30]]),
];
const lm = networkMap(live, null);
const c = siteCloseUp(lm, live, 'INNSA', 20 * H)!;
ok('a close-up lists the lanes into and out of the site', c.arriving.map((l) => l.key).join() === 'PNQ>INNSA|road' && c.leaving.map((l) => l.key).join() === 'INNSA>NLRTM|ocean', JSON.stringify([c.arriving.map((l) => l.key), c.leaving.map((l) => l.key)]));
ok('the shipments at the site now are those waiting there between legs', c.here.join() === 'S-wait', c.here.join());
ok('the shipments on the way in are those moving on a leg that ends at the site', c.coming.join() === 'S-road', c.coming.join());
ok('a delivered shipment and one already past the site are neither here nor coming', !c.here.includes('S-done') && !c.coming.includes('S-sea') && !c.here.includes('S-sea'));
const [[cw, cs], [ce, cn]] = c.bounds;
const PNQ = LOCATIONS.find((l) => l.id === 'PNQ')!;
ok('the close-up frames the site and the far end of its road legs', cw <= Math.min(72.95, PNQ.lon) && ce >= Math.max(72.95, PNQ.lon) && cs <= PNQ.lat && cn >= 18.95, JSON.stringify(c.bounds));
ok('the long sea lane runs off the edge instead of widening the frame', ce - cw < 20 && cn - cs < 20, JSON.stringify(c.bounds));
const jfk = siteCloseUp(lm, live, 'JFK', 20 * H)!;
ok('a site with no road legs gets a fixed frame around it', Math.abs(jfk.bounds[1][0] - jfk.bounds[0][0] - 2 * CLOSE_LONE_HALF) < 0.02 && jfk.coming.join() === 'S-air', JSON.stringify(jfk.bounds));
const quiet = siteCloseUp(lm, live, 'SGSIN', 20 * H)!;
ok('a site nothing uses has an empty close-up, not an error', quiet.arriving.length === 0 && quiet.leaving.length === 0 && quiet.here.length === 0 && quiet.coming.length === 0);
ok('a site the map does not have gives no close-up', siteCloseUp(lm, live, 'NOWHERE', 0) === null);

// ---- the basemap ----
ok('the basemap carries land and borders as GeoJSON', BASEMAP.land.type === 'FeatureCollection' && BASEMAP.land.features.length > 0 && BASEMAP.borders.type === 'Feature');
ok('the basemap refers to no outside file', !/https?:\/\//.test(JSON.stringify(BASEMAP)));

done();
