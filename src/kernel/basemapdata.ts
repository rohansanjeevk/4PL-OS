// The maps' detailed basemaps (#705): Natural Earth 1:50m and 1:10m land, borders and (at 1:10m) state and province
// lines for India and the United States, and Natural Earth populated places for labels. Each is a file in the app's
// folder (src/assets/basemap-50m.gz.wasm, basemap-10m.gz.wasm, ne-places.gz.wasm, made by scripts/gen-basemap.mjs),
// fetched from the same folder only when a map needs it, so no map service is ever contacted. The 1:110m outline
// in src/assets/basemap.ts still draws the first frame. Which scale draws at which zoom is decided here.

export type BasemapScale = '110m' | '50m' | '10m';
/** Below this zoom the 1:110m outline is drawn; from it, 1:50m (once loaded). */
export const ZOOM_50M = 2;
/** From this zoom, 1:10m (once loaded). */
export const ZOOM_10M = 4.5;
/** The 1:10m file is fetched once the view comes this close, a little before it is drawn. */
export const FETCH_10M_AT = 3.5;

/** The scale drawn at a zoom, given which detailed files have arrived: a coarser one stands in until then. */
export function scaleAt(zoom: number, have: { m50: boolean; m10: boolean }): BasemapScale {
  if (zoom >= ZOOM_10M && have.m10) return '10m';
  if (zoom >= ZOOM_50M && have.m50) return '50m';
  return '110m';
}

/** The zoom range [min, max) each scale's layers draw in, given which files have arrived. Ranges never overlap and
 * together cover every zoom, so exactly one land layer draws at any zoom. */
export function scaleRanges(have: { m50: boolean; m10: boolean }): Record<BasemapScale, [number, number]> {
  const top = 24;
  const at50 = have.m50 ? ZOOM_50M : top;
  const at10 = have.m10 ? ZOOM_10M : top;
  const end110 = Math.min(at50, at10);
  return {
    '110m': [0, end110],
    '50m': have.m50 ? [ZOOM_50M, at10] : [top, top],
    '10m': have.m10 ? [have.m50 ? ZOOM_10M : end110, top] : [top, top],
  };
}

export interface FeatureCollection {
  type: 'FeatureCollection';
  features: { type: 'Feature'; properties: Record<string, unknown>; geometry: { type: 'Polygon' | 'LineString'; coordinates: unknown } }[];
}
export interface BasemapFile {
  meta: { source?: string; scale?: string; q: number; layers: { id: string; type: 'polygon' | 'line'; count: number }[] };
  layers: Record<string, FeatureCollection>;
}

/** Read the raw (already unzipped) bytes of a basemap file (layout in scripts/basemap-format.mjs). */
export function decodeBasemap(bytes: Uint8Array): BasemapFile {
  if (String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== 'NEB1') throw new Error('Not a basemap file');
  const hl = bytes[4] | (bytes[5] << 8) | (bytes[6] << 16) | (bytes[7] << 24);
  const meta = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + hl))) as BasemapFile['meta'];
  let i = 8 + hl;
  const v = () => {
    let r = 0,
      s = 0,
      b: number;
    do {
      b = bytes[i++];
      r |= (b & 0x7f) << s;
      s += 7;
    } while (b & 0x80);
    return r >>> 0;
  };
  const unzig = (n: number) => (n >>> 1) ^ -(n & 1);
  const q = meta.q;
  const layers: Record<string, FeatureCollection> = {};
  for (const l of meta.layers) {
    let x = 0,
      y = 0;
    const pts = () => {
      const n = v();
      const out: [number, number][] = new Array(n);
      for (let k = 0; k < n; k++) {
        x += unzig(v());
        y += unzig(v());
        out[k] = [Math.round(x * q * 1e6) / 1e6, Math.round(y * q * 1e6) / 1e6];
      }
      return out;
    };
    const features: FeatureCollection['features'] = [];
    for (let g = 0; g < l.count; g++) {
      if (l.type === 'polygon') {
        const rings = v();
        const coords: [number, number][][] = [];
        for (let r = 0; r < rings; r++) coords.push(pts());
        features.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: coords } });
      } else features.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pts() } });
    }
    layers[l.id] = { type: 'FeatureCollection', features };
  }
  return { meta, layers };
}

async function gunzipFetch(url: URL): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`a map file did not load (${res.status})`);
  return new Uint8Array(await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}

const levels = new Map<string, Promise<BasemapFile>>();
/** A detailed basemap, fetched and unpacked once (1:50m about 0.1 MB, 1:10m about 0.9 MB). */
export function loadBasemap(scale: '50m' | '10m'): Promise<BasemapFile> {
  let p = levels.get(scale);
  if (!p) {
    p = gunzipFetch(scale === '50m' ? new URL('../assets/basemap-50m.gz.wasm', import.meta.url) : new URL('../assets/basemap-10m.gz.wasm', import.meta.url)).then(decodeBasemap);
    p.catch(() => levels.delete(scale));
    levels.set(scale, p);
  }
  return p;
}

/** A Natural Earth populated place. rank: Natural Earth scalerank, 0 the most prominent to 10. */
export interface NePlace {
  name: string;
  lat: number;
  lon: number;
  rank: number;
  population: number;
  country: string;
  /** 2 a national capital, 1 a state or province capital, 0 neither */
  capital: number;
}
type NeRow = [string, number, number, number, number, string, number];
export function nePlacesFrom(file: { rows: NeRow[] }): NePlace[] {
  return file.rows.map(([name, lat, lon, rank, population, country, capital]) => ({ name, lat, lon, rank, population, country, capital }));
}
let placesP: Promise<NePlace[]> | null = null;
/** Natural Earth's populated places (about 7,300; 0.14 MB), fetched once. */
export function loadNePlaces(): Promise<NePlace[]> {
  placesP ??= gunzipFetch(new URL('../assets/ne-places.gz.wasm', import.meta.url)).then((b) => nePlacesFrom(JSON.parse(new TextDecoder().decode(b))));
  placesP.catch(() => (placesP = null));
  return placesP;
}
