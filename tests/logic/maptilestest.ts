// Street-level map tiles (#706): the market list in the app matches scripts/tile-markets.json, a tile address is
// accepted only when it is a plain public https address, the market under a point is the smallest box holding it,
// and the security headers name the tile bucket only when one is configured. With nothing configured the maps keep
// the bundled basemap and contact no tile host (tests/browser/lanemap.spec.ts holds that end).
import { ok, done } from './_ok';
import { readFileSync } from 'node:fs';
import { TILE_MARKETS, TILES_ATTRIBUTION, cleanTilesUrl, lookFor, marketAt, tilesBaseUrl, tilesGlyphsUrl, tilesSourceUrl, tilesSpriteUrl } from '../../src/kernel/maptiles';
import { contentSecurityPolicy, tilesOrigin } from '../../scripts/security-headers.mjs';

const json = (JSON.parse(readFileSync('scripts/tile-markets.json', 'utf8')) as { markets: { id: string; name: string; bbox: number[]; maxzoom: number; file: string }[] }).markets;
ok('the app and the script list the same markets', JSON.stringify(json) === JSON.stringify(TILE_MARKETS.map((m) => ({ id: m.id, name: m.name, bbox: m.bbox, maxzoom: m.maxzoom, file: m.file }))));
ok('every market box is west,south,east,north and inside the world', TILE_MARKETS.every((m) => m.bbox[0] < m.bbox[2] && m.bbox[1] < m.bbox[3] && m.bbox[0] >= -180 && m.bbox[2] <= 180 && m.bbox[1] >= -90 && m.bbox[3] <= 90));
ok('default zooms stay modest', TILE_MARKETS.every((m) => m.maxzoom >= 9 && m.maxzoom <= 12));
ok('every market file is a pmtiles file named for the market', TILE_MARKETS.every((m) => m.file === `${m.id}.pmtiles`));

// the boxes match the road regions, turned into west,south,east,north
const roads = (JSON.parse(readFileSync('scripts/road-regions.json', 'utf8')) as { regions: { id: string; bbox: number[] }[] }).regions;
ok(
  'tile boxes match the road region boxes',
  TILE_MARKETS.every((m) => {
    const r = roads.find((x) => x.id === m.id);
    return r != null && JSON.stringify(m.bbox) === JSON.stringify([r.bbox[1], r.bbox[0], r.bbox[3], r.bbox[2]]);
  }),
);

ok('no address means tiles off', cleanTilesUrl(undefined) === null && cleanTilesUrl('') === null && cleanTilesUrl('  ') === null);
ok('an https bucket address is kept, trailing slash dropped', cleanTilesUrl('https://tiles.example.com/') === 'https://tiles.example.com');
ok('a path under the bucket is kept', cleanTilesUrl('https://pub-abc.r2.dev/maps/') === 'https://pub-abc.r2.dev/maps');
ok('plain http is refused', cleanTilesUrl('http://tiles.example.com') === null);
ok('http on this machine is allowed for a local test server', cleanTilesUrl('http://127.0.0.1:8080/') === 'http://127.0.0.1:8080');
ok('credentials in the address are refused', cleanTilesUrl('https://key:secret@tiles.example.com') === null);
ok('a signed address (query) is refused', cleanTilesUrl('https://tiles.example.com?sig=abc') === null);
ok('nonsense is refused', cleanTilesUrl('tiles.example.com') === null && cleanTilesUrl('javascript:alert(1)') === null);
ok('with no window there is no tile address', tilesBaseUrl() === null);

const at = (lon: number, lat: number) => marketAt(lon, lat)?.id ?? null;
ok('Mumbai is India', at(72.88, 19.07) === 'in');
ok('Dubai is the Gulf states', at(55.27, 25.2) === 'gcc');
ok('Tokyo is Japan', at(139.69, 35.68) === 'jp');
ok('Singapore is Southeast Asia', at(103.85, 1.29) === 'sea');
ok('Rotterdam is Europe', at(4.48, 51.92) === 'eu');
ok('Chicago is the United States', at(-87.63, 41.88) === 'us');
ok('Sydney is Australia', at(151.21, -33.87) === 'au');
ok('mid-Atlantic is no market', at(-30, 0) === null);
ok('the attribution names OpenStreetMap contributors', TILES_ATTRIBUTION.includes('OpenStreetMap contributors'));

const base = 'https://tiles.example.com';
ok('a market source address uses the pmtiles protocol', tilesSourceUrl(base, TILE_MARKETS[0]) === 'pmtiles://https://tiles.example.com/in.pmtiles');
ok('label fonts come from the same bucket', tilesGlyphsUrl(base) === 'https://tiles.example.com/fonts/{fontstack}/{range}.pbf');
ok('label icons come from the same bucket', tilesSpriteUrl(base) === 'https://tiles.example.com/sprites/v4/light');
ok('a dark screen gets the dark icons (#1060)', tilesSpriteUrl(base, 'dark') === 'https://tiles.example.com/sprites/v4/dark');
ok('the look follows the page background', lookFor('rgb(242, 241, 236)') === 'light' && lookFor('rgb(16, 17, 19)') === 'dark' && lookFor('rgba(16 17 19 / 1)') === 'dark');
ok('a colour it cannot read is light, as before', lookFor('') === 'light' && lookFor('#101113') === 'light');

// the Content-Security-Policy names the bucket only when MAP_TILES_URL is set, for tile reads and label icons
const withTiles = contentSecurityPolicy('https://abcdefgh.supabase.co', 'https://tiles.example.com');
// exact directive tokens only: a host is named when a whole token equals its parsed origin, never by substring
const directiveTokens = (policy: string, name: string) => policy.split('; ').find((d) => d.startsWith(`${name} `))?.split(' ').slice(1) ?? [];
ok('connect-src names the tile bucket when configured', JSON.stringify(directiveTokens(withTiles, 'connect-src')) === JSON.stringify(["'self'", 'blob:', 'https://abcdefgh.supabase.co', 'wss://abcdefgh.supabase.co', 'https://tiles.example.com']));
ok('img-src names the tile bucket when configured', directiveTokens(withTiles, 'img-src').some((t) => t === 'https://tiles.example.com'));
ok('no tile bucket in the policy when unset', !directiveTokens(contentSecurityPolicy('https://abcdefgh.supabase.co'), 'connect-src').some((t) => t === 'https://tiles.example.com') && !directiveTokens(contentSecurityPolicy(undefined, undefined), 'img-src').some((t) => new URL(t, 'https://placeholder.invalid').hostname.endsWith('.r2.dev')));
ok('a non-https tile address is left out of the policy', tilesOrigin('http://tiles.example.com') === null && tilesOrigin('https://tiles.example.com/maps') === 'https://tiles.example.com');
ok('tile origin is the parsed origin exactly, lookalikes are different origins', tilesOrigin('https://tiles.example.com.evil.example/maps') === 'https://tiles.example.com.evil.example' && cleanTilesUrl('https://tiles.example.com@evil.example') === null);

done();
