// Road networks by market (#548): the region list in the app matches scripts/road-regions.json, every region has a
// file, places pick the right region, and a region still waiting for its data says so instead of guessing.
import { ok, done } from './_ok';
import { readFileSync, existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { ROAD_REGIONS, regionOf } from '../../src/kernel/roadregions';
import { decodeRoads } from '../../src/kernel/roads';
import { LOC } from '../../src/kernel/ref';

const json = (JSON.parse(readFileSync('scripts/road-regions.json', 'utf8')) as { regions: { id: string; name: string; file: string; bbox: number[]; extracts: string[] }[] }).regions;
ok('the app and the script list the same regions', JSON.stringify(json.map((r) => [r.id, r.name, r.bbox])) === JSON.stringify(ROAD_REGIONS.map((r) => [r.id, r.name, r.bbox])));
ok('every region has a file that reads', json.every((r) => existsSync(`src/assets/${r.file}`) && decodeRoads(gunzipSync(readFileSync(`src/assets/${r.file}`))).meta != null));
ok('every region names at least one extract', json.every((r) => r.extracts.length > 0));
const at = (lat: number, lon: number) => regionOf({ lat, lon })?.id ?? null;
ok('Mumbai is India', at(19.07, 72.88) === 'in');
ok('Dubai is the Gulf', at(25.2, 55.27) === 'gcc');
ok('Singapore is Southeast Asia', at(1.29, 103.85) === 'sea');
ok('Shanghai is China', at(31.23, 121.47) === 'cn');
ok('Tokyo is Japan', at(35.68, 139.69) === 'jp');
ok('Rotterdam and Hamburg are Europe', at(51.92, 4.48) === 'eu' && at(53.55, 9.99) === 'eu');
ok('Chicago and Los Angeles are the US', at(41.88, -87.63) === 'us' && at(34.05, -118.24) === 'us');
ok('Toronto, a Canadian place, is Canada', regionOf({ lat: 43.65, lon: -79.38, country: 'CA' })?.id === 'ca');
ok('a Seattle place with its country is the US', regionOf({ lat: 47.6, lon: -122.3, country: 'US' })?.id === 'us');
ok('the app and the script list the same countries', JSON.stringify(json.map((r) => (r as unknown as { countries: string[] }).countries)) === JSON.stringify(ROAD_REGIONS.map((r) => r.countries)));
ok('Mexico City is Mexico', at(19.43, -99.13) === 'mx');
ok('São Paulo is Brazil', at(-23.55, -46.63) === 'br');
ok('Sydney is Australia', at(-33.87, 151.21) === 'au');
ok('mid-ocean is no region', at(0, -30) === null);
ok('every place on record has a region', Object.values(LOC).every((l) => regionOf(l) != null), Object.values(LOC).filter((l) => !regionOf(l)).map((l) => l.id).join());
done();
