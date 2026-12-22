// Street-level vector tiles from OpenStreetMap (#706): one PMTiles file per market, cut from the free Protomaps
// basemap builds by scripts/gen-tiles.sh and hosted by the owner on Cloudflare R2. The standalone build points at
// the bucket's public address through MAP_TILES_URL (vite.config.ts writes it into /backend-config.js beside the
// Supabase settings; it is a public address, not a secret). When it is unset or not an https address, nothing here
// is used and every map draws the bundled Natural Earth basemap exactly as before, with no outside request: the
// Claude artifact never carries the setting, so it never contacts a tile host. The market list mirrors
// scripts/tile-markets.json (maptilestest checks the two agree); bounding boxes match scripts/road-regions.json.

export interface TileMarket {
  id: string;
  name: string;
  /** [west, south, east, north] in degrees, the order `pmtiles extract --bbox` takes */
  bbox: [number, number, number, number];
  /** the zoom scripts/gen-tiles.sh cuts to unless told otherwise: modest files, street detail needs a higher one */
  maxzoom: number;
  /** the file name in the bucket */
  file: string;
}

export const TILE_MARKETS: TileMarket[] = [
  { id: 'in', name: 'India', bbox: [68, 6, 97.5, 37.5], maxzoom: 11, file: 'in.pmtiles' },
  { id: 'gcc', name: 'Gulf states', bbox: [34, 16, 60, 32.5], maxzoom: 12, file: 'gcc.pmtiles' },
  { id: 'jp', name: 'Japan', bbox: [122.5, 24, 146, 46], maxzoom: 12, file: 'jp.pmtiles' },
  { id: 'sea', name: 'Southeast Asia', bbox: [92, -11, 141.5, 24], maxzoom: 11, file: 'sea.pmtiles' },
  { id: 'cn', name: 'China', bbox: [73, 18, 135.5, 54], maxzoom: 10, file: 'cn.pmtiles' },
  { id: 'eu', name: 'Western and central Europe', bbox: [-11, 35.5, 24.5, 61], maxzoom: 9, file: 'eu.pmtiles' },
  { id: 'mx', name: 'Mexico', bbox: [-118.5, 14.3, -86.5, 32.8], maxzoom: 12, file: 'mx.pmtiles' },
  { id: 'us', name: 'United States', bbox: [-125, 24.3, -66.8, 49.5], maxzoom: 10, file: 'us.pmtiles' },
  { id: 'ca', name: 'Canada', bbox: [-141, 41.6, -52.5, 70], maxzoom: 10, file: 'ca.pmtiles' },
  { id: 'br', name: 'Brazil', bbox: [-74, -34, -34.5, 5.5], maxzoom: 11, file: 'br.pmtiles' },
  { id: 'au', name: 'Australia', bbox: [112.5, -44, 154, -10], maxzoom: 12, file: 'au.pmtiles' },
];

/** The credit every map shows while tiles are drawn (OpenStreetMap's licence asks for it). */
export const TILES_ATTRIBUTION = '© OpenStreetMap contributors';

/** Below this zoom the bundled basemap is detail enough and no tile file is opened. */
export const TILES_MIN_ZOOM = 5;

/**
 * A public tile base address, cleaned, or null when it is missing or unusable. Only https is accepted (http on
 * this machine, for a local test server), with no credentials, query or fragment: the address is written into a
 * public config file, so anything secret-looking in it is refused rather than shipped.
 */
export function cleanTilesUrl(raw: string | undefined | null): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw.trim());
    const local = u.hostname === '127.0.0.1' || u.hostname === 'localhost';
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) return null;
    if (u.username || u.password || u.search || u.hash) return null;
    return (u.origin + u.pathname).replace(/\/+$/, '');
  } catch {
    return null;
  }
}

/** The tile base address this build carries, or null: tiles off, bundled basemap only. */
export function tilesBaseUrl(): string | null {
  if (typeof window === 'undefined') return null;
  return cleanTilesUrl((window as { __BACKEND?: { mapTilesUrl?: string } }).__BACKEND?.mapTilesUrl);
}

/** The market whose box holds a point, the smallest such box first (the Gulf box overlaps India's edge), or null. */
export function marketAt(lon: number, lat: number): TileMarket | null {
  let best: TileMarket | null = null;
  let bestArea = Infinity;
  for (const m of TILE_MARKETS) {
    const [w, s, e, n] = m.bbox;
    if (lon < w || lon > e || lat < s || lat > n) continue;
    const area = (e - w) * (n - s);
    if (area < bestArea) {
      best = m;
      bestArea = area;
    }
  }
  return best;
}

/** The MapLibre source address for one market's file under a tile base address. */
export function tilesSourceUrl(base: string, market: TileMarket): string {
  return `pmtiles://${base}/${market.file}`;
}

/**
 * Label fonts and icons live in the same bucket, beside the tile files (scripts/gen-tiles.sh copies them from the
 * Protomaps basemaps assets), so labels need no font server. If they were not uploaded, labels simply do not draw;
 * the streets still do.
 */
export function tilesGlyphsUrl(base: string): string {
  return `${base}/fonts/{fontstack}/{range}.pbf`;
}
/** The streets come in two looks (#1060): their fills, labels and icons must match the screen they sit in. */
export type TileLook = 'light' | 'dark';
export function tilesSpriteUrl(base: string, look: TileLook = 'light'): string {
  return `${base}/sprites/v4/${look}`;
}
/** The look for a page background, given as the browser resolves it: rgb(23, 25, 28). Anything else reads as light. */
export function lookFor(background: string): TileLook {
  const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(background.trim());
  return m && 0.2126 * Number(m[1]) + 0.7152 * Number(m[2]) + 0.0722 * Number(m[3]) < 128 ? 'dark' : 'light';
}
