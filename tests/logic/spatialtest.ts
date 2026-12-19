// Spatial building blocks (#445): distance from a point to a lane and the corridor around it (a point on the Pune
// road leg is in, one 50 km off it is out), H3 cells for a lane and for an area, a weather warning's area finding the
// lanes it crosses (and agreeing with the weather screen's own road check), lanes near a point, the hexagon heatmap
// and its GeoJSON, and where a shipment is placed on it.
import { ok, done } from './_ok';
import {
  cellEdgeKm, cellOf, cellsForArea, cellsForLane, distanceToLaneKm, hexGeoJSON, hexHeat, hexPoints, inCorridor, indexLanes, laneCorridor, lanesInArea, lanesNear, legLine, nearLane, ringsFor, shipmentPoint, HEAT_RES, LANE_RES,
} from '../../src/kernel/spatial';
import { PROFILES } from '../../src/kernel/samplelanes';
import { lanesHit, warningId, type WeatherWarning } from '../../src/kernel/weather';
import { HEAT_RAMP } from '../../src/kernel/laneheat';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';
import { LOC } from '../../src/kernel/ref';
import type { ExceptionState, Mode, ShipmentState } from '../../src/kernel/types';

const road = { mode: 'road' as Mode, from: 'PNQ', to: 'INNSA' };
const puneRoad = { id: 'PUNE_ROAD', legs: [road] };
const A = LOC.PNQ,
  B = LOC.INNSA;
const mid = { lat: (A.lat + B.lat) / 2, lon: (A.lon + B.lon) / 2 };

// ---------- near a lane ----------
ok('a point on the Pune road leg is on the lane', distanceToLaneKm(mid, puneRoad) < 1, `${distanceToLaneKm(mid, puneRoad).toFixed(2)} km`);
ok('nearLane takes a point on the leg', nearLane(mid, puneRoad, 5));
// about 50 km off the line: 0.55 degrees north of the middle, the line running about 22 degrees off east-west
const off = { lat: mid.lat + 0.55, lon: mid.lon };
const offKm = distanceToLaneKm(off, puneRoad);
ok('the test point is about 50 km off the leg', offKm > 45 && offKm < 60, `${offKm.toFixed(1)} km`);
ok('nearLane rejects a point 50 km away at 25 km', !nearLane(off, puneRoad, 25) && nearLane(off, puneRoad, 70));
ok('a lane given as a list of legs reads the same', distanceToLaneKm(off, [road]) === offKm);
ok('a warehouse leg is measured to its site', Math.abs(distanceToLaneKm(B, [{ mode: 'warehouse', from: 'INNSA', to: 'INNSA' }])) < 0.01);
ok('a leg to a place the catalogue does not know has no line, and no distance', legLine({ mode: 'road', from: 'PNQ', to: 'NOWHERE' }) === null && distanceToLaneKm(mid, [{ mode: 'road', from: 'PNQ', to: 'NOWHERE' }]) === Infinity);

// ---------- the corridor ----------
const corridor = laneCorridor(puneRoad, 25);
ok('the corridor around the Pune road leg holds a point on it', corridor.features.length >= 1 && inCorridor(mid, corridor));
ok('the corridor rejects a point 50 km away', !inCorridor(off, corridor));
ok('the corridor holds both ends of the leg', inCorridor(A, corridor) && inCorridor(B, corridor));
const sea = { id: 'SEA', legs: [{ mode: 'ocean' as Mode, from: 'INNSA', to: 'NLRTM' }] };
const seaCorridor = laneCorridor(sea, 50);
ok('a long sea leg is buffered in pieces', seaCorridor.features.length > 10, `${seaCorridor.features.length} pieces`);
ok('the sea corridor holds the Suez Canal and not Cairo', inCorridor({ lat: 30.6, lon: 32.33 }, seaCorridor) && !inCorridor({ lat: 30.04, lon: 31.24 }, seaCorridor));
ok('nearLane on the sea leg agrees with its corridor at Suez', nearLane({ lat: 30.6, lon: 32.33 }, sea, 50));

// ---------- cells ----------
ok('a hexagon at the lane resolution is about 9 km on an edge', cellEdgeKm(LANE_RES) > 7 && cellEdgeKm(LANE_RES) < 11, cellEdgeKm(LANE_RES).toFixed(1));
const laneCells = cellsForLane(puneRoad);
ok('the Pune road leg passes through the cells of both its ends and its middle', laneCells.has(cellOf(A)) && laneCells.has(cellOf(B)) && laneCells.has(cellOf(mid)), `${laneCells.size} cells`);
ok('a lane line has no gaps: about one cell per cell-width of road', laneCells.size >= Math.floor(distanceToLaneKm(A, [{ mode: 'warehouse', from: 'INNSA', to: 'INNSA' }]) / (cellEdgeKm(LANE_RES) * 2)));
const wide = cellsForLane(puneRoad, LANE_RES, 30);
ok('widening a lane by 30 km adds rings of cells and keeps its own', wide.size > laneCells.size * 3 && [...laneCells].every((c) => wide.has(c)) && ringsFor(30, LANE_RES) >= 2);
ok('the widened cells reach a point 25 km off the leg', wide.has(cellOf({ lat: mid.lat + 0.25, lon: mid.lon })));
const area = cellsForArea({ lat: mid.lat, lon: mid.lon, km: 20 });
ok('a 20 km area overlaps a handful of cells, its centre among them', area.size > 5 && area.has(cellOf(mid)), `${area.size} cells`);
ok('a tiny area still has its centre cell', cellsForArea({ lat: mid.lat, lon: mid.lon, km: 0.2 }).has(cellOf(mid)));
const square = { type: 'Polygon' as const, coordinates: [[[73, 18.5], [74, 18.5], [74, 19.2], [73, 19.2], [73, 18.5]]] };
ok('a polygon area works too', cellsForArea(square).has(cellOf(mid)));

// ---------- an area finds the lanes it crosses ----------
const index = indexLanes(PROFILES);
const warnedArea = { lat: mid.lat, lon: mid.lon, km: 20 };
const hit = lanesInArea(warnedArea, index);
const usesRoad = PROFILES.filter((l) => l.legs.some((g) => g.mode === 'road' && ((g.from === 'PNQ' && g.to === 'INNSA') || (g.from === 'INNSA' && g.to === 'PNQ')))).map((l) => l.id);
ok('a warning area across the Pune road leg returns every lane that drives it', usesRoad.length > 0 && usesRoad.every((id) => hit.includes(id)), `hit ${hit.join(', ')}; road ${usesRoad.join(', ')}`);
const base = { region: 'Between Pune and the port', places: [] as string[], area: warnedArea, kind: 'rain' as const, level: 'orange' as const, from: 0, to: 1, source: 'test', issuedAt: 0 };
const w: WeatherWarning = { id: warningId(base), ...base };
const weatherRoad = lanesHit(w, PROFILES).filter((h) => h.legs.some((g) => g.how === 'road')).map((h) => h.id).sort();
ok('it agrees with the weather screen on the road legs the area crosses', JSON.stringify(hit.filter((id) => weatherRoad.includes(id)).sort()) === JSON.stringify(weatherRoad), `spatial ${hit.join(', ')}; weather ${weatherRoad.join(', ')}`);
ok('an area out at sea, far from any lane, returns none', lanesInArea({ lat: -40, lon: -120, km: 50 }, index).length === 0);
ok('an area over the Red Sea finds the lanes through Suez', lanesInArea({ lat: 21, lon: 38, km: 60 }, index).some((id) => PROFILES.find((l) => l.id === id)!.legs.some((g) => g.from === 'INNSA' && g.to === 'NLRTM')));
const near = lanesNear(off, index, 70);
ok('lanes near a point come nearest first, each within the distance', near.length > 0 && near.every((x, i) => x.km <= 70 && (i === 0 || near[i - 1].km <= x.km)) && near.some((x) => usesRoad.includes(x.id)));
ok('no lanes near a point in the middle of the Pacific', lanesNear({ lat: 0, lon: -150 }, index, 100).length === 0);

// ---------- the heatmap ----------
const pts = [mid, mid, mid, { lat: mid.lat + 0.01, lon: mid.lon }, LOC.NLRTM, LOC.CNSHA, LOC.CNSHA];
const heat = hexHeat(pts);
ok('points are counted per cell, fullest first', heat.cells[0].n === 4 && heat.cells.reduce((a, c) => a + c.n, 0) === pts.length && heat.lo === 1 && heat.hi === 4, JSON.stringify(heat.cells.map((c) => c.n)));
ok('the fullest cell is the brightest step and the emptiest the darkest', heat.cells[0].step === 4 && heat.cells[heat.cells.length - 1].step === 0);
ok('one cell alone sits in the middle step', hexHeat([mid]).cells[0].step === 2 && hexHeat([]).cells.length === 0);
const gj = hexGeoJSON(heat.cells);
const closed = (r: [number, number][]) => r.length >= 7 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1];
ok('each cell is a closed outline coloured from the lane heatmap ramp', gj.features.every((f) => closed(f.geometry.coordinates[0]) && HEAT_RAMP.includes(f.properties.colour)), gj.features.map((f) => f.geometry.coordinates[0].length).join(','));
const dateLine = hexGeoJSON(hexHeat([{ lat: 0, lon: 179.9 }]).cells)[`features`][0].geometry.coordinates[0];
ok('a hexagon on the date line does not wrap round the world', Math.max(...dateLine.map((p) => p[0])) - Math.min(...dateLine.map((p) => p[0])) < 5);
ok('the heatmap resolution is coarser than the lane index', HEAT_RES < LANE_RES);

// ---------- where things are placed ----------
const t0 = Date.UTC(2026, 11, 1);
const H = 36e5;
const ship = (id: string, delivered = false) =>
  ({
    id,
    actualDelivery: delivered ? t0 + 30 * H : undefined,
    predictedEta: t0 + 20 * H,
    plannedEta: t0 + 20 * H,
    legs: [{ seq: 0, from: 'PNQ', to: 'INNSA', mode: 'road', milestones: [{ code: 'PICKED_UP', plannedAt: t0, locationId: 'PNQ' }, { code: 'DELIVERED', plannedAt: t0 + 10 * H, locationId: 'INNSA' }] }],
  }) as unknown as ShipmentState;
const moving = shipmentPoint(ship('S1'), t0 + 5 * H)!;
ok('a shipment halfway along its road leg is placed between the two ends', moving && nearLane(moving, puneRoad, 5) && moving.lon < A.lon && moving.lon > B.lon, JSON.stringify(moving));
const before = shipmentPoint(ship('S1'), t0 - H)!;
ok('a shipment not yet started is placed where it starts', Math.abs(before.lat - A.lat) < 1e-9 && Math.abs(before.lon - A.lon) < 1e-9);
ok('a delivered shipment is not placed', shipmentPoint(ship('S2', true), t0 + 5 * H) === null);
const exc = (shipmentId: string, state: ExceptionState['state']) => ({ id: `e${shipmentId}${state}`, shipmentId, state }) as ExceptionState;
const ships = [ship('S1'), ship('S2', true), ship('S3')];
ok('the shipments measure places every tracked shipment not yet delivered', hexPoints('ships', ships, [], t0 + 5 * H).length === 2);
ok('the exceptions measure counts open and acknowledged exceptions on shipments it can place', hexPoints('exceptions', ships, [exc('S1', 'open'), exc('S3', 'acknowledged'), exc('S1', 'resolved'), exc('S2', 'open'), exc('S9', 'open')], t0 + 5 * H).length === 2);
ok('the heatmap measures are defined in the metrics catalogue', !!OTHER_DEFINITIONS.hexHeat && /not yet delivered/.test(OTHER_DEFINITIONS.hexHeat.definition));

done();
