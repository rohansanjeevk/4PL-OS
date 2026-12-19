// The place finder (#375): the shipped gazetteer holds towns, airports and seaports with positions and time zones,
// and a search by name or code finds the right one first, preferring the kind that suits the site type.
import { ok, done } from './_ok';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describePlace, fold, gazetteerFrom, kindFor, km, nearestPlace, searchPlaces } from '../../src/kernel/places';

const g = gazetteerFrom(JSON.parse(gunzipSync(readFileSync('src/assets/places.gz.wasm')).toString('utf8')));
const n = (k: string) => g.places.filter((p) => p.kind === k).length;
ok('the list holds tens of thousands of towns, thousands of airports and seaports', n('city') > 40_000 && n('airport') > 5_000 && n('port') > 3_000, `${n('city')} ${n('airport')} ${n('port')}`);
ok('every place has a valid position, a two-letter country and a time zone', g.places.every((p) => Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 && /^[A-Z]{2}$/.test(p.country) && /\//.test(p.tz) || p.tz === 'UTC' || p.tz.startsWith('Etc')));
ok('the file is small enough to load with a screen', readFileSync('src/assets/places.gz.wasm').length < 2_000_000);

ok('names fold: accents, case and punctuation do not matter', fold('Nhava Sheva (JNPT)') === 'nhava sheva jnpt' && fold('Düsseldorf') === 'dusseldorf');

const city = searchPlaces(g, 'Bhiwandi', { prefer: 'city' })[0];
ok('a town is found by name, with its position and time zone', city?.name === 'Bhiwandi' && city.country === 'IN' && Math.abs(city.lat - 19.3) < 0.1 && city.tz === 'Asia/Kolkata', JSON.stringify(city));
const port = searchPlaces(g, 'Rotterdam', { prefer: kindFor('port') })[0];
ok('for a port, the seaport comes first, with its UN/LOCODE', port?.kind === 'port' && port.code === 'NLRTM' && port.tz === 'Europe/Amsterdam', JSON.stringify(port));
const air = searchPlaces(g, 'Rotterdam', { prefer: kindFor('airport') })[0];
ok('for an airport, the airport comes first, with its IATA code', air?.kind === 'airport' && air.code === 'RTM');
ok('for a distribution centre, the town comes first', searchPlaces(g, 'Rotterdam', { prefer: kindFor('dc') })[0]?.kind === 'city');
ok('a code typed in full finds its place first', searchPlaces(g, 'innsa')[0]?.code === 'INNSA' && searchPlaces(g, 'MAA')[0]?.code === 'MAA');
ok('the English name of a port finds it (Jebel Ali)', searchPlaces(g, 'Jebel Ali', { prefer: 'port' })[0]?.code === 'AEJEA');
ok('a country narrows the list', searchPlaces(g, 'Rotterdam', { country: 'US' }).every((p) => p.country === 'US') && searchPlaces(g, 'Rotterdam', { country: 'US' }).length > 0);
ok('one letter finds nothing; nonsense finds nothing', searchPlaces(g, 'R').length === 0 && searchPlaces(g, 'zzqxj').length === 0);
ok('at most eight matches by default', searchPlaces(g, 'san').length === 8);

ok('distance is great-circle km', Math.abs(km({ lat: 19.08, lon: 72.88 }, { lat: 28.61, lon: 77.21 }) - 1150) < 20);
const near = nearestPlace(g, 19.25, 73.1);
ok('a point on the map borrows the nearest listed place, a few km away', !!near && near.km < 20 && near.p.country === 'IN' && near.p.tz === 'Asia/Kolkata', JSON.stringify(near));
ok('mid-ocean has no near place', nearestPlace(g, -40, -120) === null);
ok('a match is described in plain words', /^Town of [\d,]+ · IN$/.test(describePlace(city)) && /^Seaport · NL · NLRTM$/.test(describePlace(port)));

done();
