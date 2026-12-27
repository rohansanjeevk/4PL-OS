// Practice data that shows what is built (#1153): a delivery day with multi-stop trips and a no-entry wait, stock behind
// the sample supplier map with some sites running out and some not, and names on a map that never cover each other.
import { ok, done } from './_ok';
import { practiceTrips } from '../../src/kernel/practicetrips';
import { laneErrors } from '../../src/kernel/lanes';
import { LOC, LOCATIONS } from '../../src/kernel/ref';
import { DEFAULT_ROAD_TIMING, noEntryErrors } from '../../src/kernel/roadtime';
import { planTrips } from '../../src/kernel/trips';
import { projectSupply, sampleSupply, sampleSupplyStock, stakes } from '../../src/kernel/suppliers';
import { projectInventory } from '../../src/kernel/inventory';
import { supplierCascade, statusAt } from '../../src/kernel/cascade';
import { placeAround, placeBeside, type Box } from '../../src/ui/viz3d/names';

const D = 864e5;
const now = Date.UTC(2026, 11, 22, 20);
const p = practiceTrips(true, now, 'AUR')!;
ok('nothing outside the sandbox', practiceTrips(false, now, 'AUR') === null && sampleSupplyStock(false, { links: new Map() }, new Map(), [], now).length === 0);
ok('the same day gives the same orders, another day others', JSON.stringify(practiceTrips(true, now + 36e5, 'AUR')!.orders) === JSON.stringify(p.orders) && practiceTrips(true, now + D, 'AUR')!.orders[0].id !== p.orders[0].id);
ok('the day is tomorrow in India', p.day === Date.UTC(2026, 11, 23, 18, 30), new Date(p.day).toISOString());
ok('ids are unique and places are not on the base book', new Set(p.orders.map((o) => o.id)).size === 9 && p.locations.every((l) => !LOC[l.id] && !LOCATIONS.some((x) => x.id === l.id)));
ok('stores and hours say they are practice', p.locations.every((l) => l.name.includes('(practice)')) && p.noEntry.sample === true && p.noEntry.city.includes('(practice)'));
const has = { place: (id: string) => !!LOC[id] || p.locations.some((l) => l.id === id), client: (id: string) => id === 'AUR' };
ok('lanes and hours pass the checks a person’s would', p.lanes.every((l) => !laneErrors(l, has).length) && !noEntryErrors(p.noEntry).length, p.lanes.flatMap((l) => laneErrors(l, has)).concat(noEntryErrors(p.noEntry)).join('; '));
ok('lanes serve only the practice client', p.lanes.every((l) => l.clients?.join() === 'AUR'));
const points = [LOC[p.site], ...p.locations].map((l) => ({ id: l.id, lat: l.lat, lon: l.lon }));
const plan = planTrips(p.site, p.orders, points, { departAt: p.day + 6 * 36e5, speedKmh: 40, serviceMin: 45, timing: DEFAULT_ROAD_TIMING, noEntry: [p.noEntry] });
const shape = plan.trips.map((t) => t.stops.map((s) => s.destination).join('>')).join(' | ');
ok('the day makes at least two trips with several stops', plan.trips.filter((t) => t.stops.length > 1).length >= 2 && plan.unplaced.length === 0, shape);
ok('one of them waits for the no-entry hours', plan.trips.some((t) => t.stops.length > 1 && t.stops.some((s) => (s.parts?.waitMin ?? 0) > 0)), shape);

// ---- stock behind the sample supplier map ----
const line = (sku: string) => ({ sku, description: sku, qty: 80, needBy: now + 9 * D });
const ship = (id: string, origin: string, destination: string, skus: string[]): any => ({
  id, plan: { ref: id, clientId: 'KES', origin, destination, lines: skus.map(line) }, createdAt: now - D, plannedEta: now + 8 * D, predictedEta: now + 8 * D,
  legs: [{ seq: 1, mode: 'road', partyId: 'P', from: origin, to: destination, details: {}, status: 'planned', milestones: [{ code: 'PICKED_UP', plannedAt: now + 2 * D, locationId: origin }] }],
  modes: ['road'], events: [], disruptions: [], status: 'Planned', currentLeg: 1, driftH: 0,
});
const ships = [ship('a', 'CNSHA', 'BHW', ['S1', 'S2']), ship('b', 'CNSHA', 'BHW', ['S1']), ship('c', 'AEJEA', 'GGN', ['S1']), ship('d', 'SGSIN', 'BLR', ['S2']), ship('e', 'CHN', 'BLR', ['S2'])];
let n = 0;
const E = (e: object) => ({ id: `e${String(n++).padStart(3, '0')}`, aggregateId: '', shipmentId: '', occurredAt: now, recordedAt: now, source: 'sim', actor: 'u', ...e }) as any;
const map = projectSupply(sampleSupply(true, ships, [], now).map(E));
const held = stakes(ships, []);
const before = projectInventory([], ships, now).positions;
const stock = sampleSupplyStock(true, map, held, before, now);
ok('stock events are marked as samples', stock.length === 2 && stock.every((e) => 'sample' in e && e.sample === true));
ok('the same map gives the same stock', JSON.stringify(sampleSupplyStock(true, map, held, before, now)) === JSON.stringify(stock));
const inv = projectInventory(stock.map(E), ships, now);
const c = supplierCascade('smp-t3-KES', map, held, inv.positions, { shockDays: 10, ttrDays: 17, now })!;
const sites = c.nodes.filter((x) => x.scope === 'site');
ok('the sample suppliers reach three receiving sites', sites.length === 3, sites.map((s) => s.subject).join());
ok('some sites run out before the supplier is back and some do not', sites.some((s) => s.runsOutDay != null) && sites.some((s) => s.runsOutDay == null), sites.map((s) => `${s.subject}:${s.ttsDays?.toFixed(1)}`).join(' '));
ok('no site or tier 1 supplier is left without cover on record', c.nodes.filter((x) => x.hop === 1 && x.subject !== 'smp-t2-KES').every((x) => !x.unrecorded && statusAt(c, x, 1) !== 'unknown'));
ok('cover carries a range', inv.positions.filter((x) => x.coverD != null).every((x) => x.coverLoD! < x.coverD! && x.coverD! < x.coverHiD!));
ok('cover already on record is left alone', sampleSupplyStock(true, map, held, inv.positions, now).length === 0);

// ---- names on the map ----
const taken: Box[] = [];
const frame: Box = [0, 0, 200, 100];
const at = [[50, 50], [55, 52], [52, 48], [51, 51], [53, 50], [195, 50]].map(([x, y]) => placeBeside(taken, x, y, 40, 13, frame));
ok('crowded names go to other sides, then are left off', at.filter(Boolean).length >= 3 && at.slice(0, 5).some((x) => x == null));
ok('none covers another and all stay in the frame', taken.every((a, i) => a[0] >= 0 && a[2] <= 200 && taken.slice(i + 1).every((b) => a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1])));
ok('a dot at the right edge has its name on the left', at[5]![0] < 195);
const shapes: Box[] = [[90, 40, 110, 60], [140, 40, 160, 60]];
const long = [placeAround(shapes, 100, 50, 10, 110, 12, frame), placeAround(shapes, 150, 50, 10, 110, 12, frame)];
ok('a long name keeps off the next shape and the next name', !!long[0] && !!long[1] && shapes.every((a, i) => a[0] >= 0 && a[2] <= 200 && shapes.slice(i + 1).every((b) => a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1])), JSON.stringify(long));
ok('a name with no room is left off', placeAround([[0, 0, 200, 100]], 100, 50, 5, 40, 12, frame) === null);
done();
