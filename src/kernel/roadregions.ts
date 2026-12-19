// Road network regions (#548): which file covers which part of the world. Mirrors scripts/road-regions.json
// (a test keeps them equal); each file is loaded only when a place inside its box needs a road distance.

export interface RoadRegion {
  id: string;
  name: string;
  /** ISO country codes the region covers: a place's country decides its region */
  countries: string[];
  /** [south, west, north, east], for places without a known country */
  bbox: [number, number, number, number];
  url: () => URL;
}

export const ROAD_REGIONS: RoadRegion[] = [
  { id: 'in', name: 'India', countries: ["IN"], bbox: [6, 68, 37.5, 97.5], url: () => new URL('../assets/roads.gz.wasm', import.meta.url) },
  { id: 'gcc', name: 'Gulf states', countries: ["AE", "SA", "QA", "KW", "BH", "OM"], bbox: [16, 34, 32.5, 60], url: () => new URL('../assets/roads-gcc.gz.wasm', import.meta.url) },
  { id: 'jp', name: 'Japan', countries: ["JP"], bbox: [24, 122.5, 46, 146], url: () => new URL('../assets/roads-jp.gz.wasm', import.meta.url) },
  { id: 'sea', name: 'Southeast Asia', countries: ["MY", "SG", "BN", "TH", "VN", "ID"], bbox: [-11, 92, 24, 141.5], url: () => new URL('../assets/roads-sea.gz.wasm', import.meta.url) },
  { id: 'cn', name: 'China', countries: ["CN"], bbox: [18, 73, 54, 135.5], url: () => new URL('../assets/roads-cn.gz.wasm', import.meta.url) },
  { id: 'eu', name: 'Western and central Europe', countries: ["DE", "NL", "BE", "LU", "FR", "CH", "AT", "IT", "ES", "PT", "PL", "CZ", "DK", "GB", "IE"], bbox: [35.5, -11, 61, 24.5], url: () => new URL('../assets/roads-eu.gz.wasm', import.meta.url) },
  { id: 'mx', name: 'Mexico', countries: ["MX"], bbox: [14.3, -118.5, 32.8, -86.5], url: () => new URL('../assets/roads-mx.gz.wasm', import.meta.url) },
  { id: 'us', name: 'United States', countries: ["US"], bbox: [24.3, -125, 49.5, -66.8], url: () => new URL('../assets/roads-us.gz.wasm', import.meta.url) },
  { id: 'ca', name: 'Canada', countries: ["CA"], bbox: [41.6, -141, 70, -52.5], url: () => new URL('../assets/roads-ca.gz.wasm', import.meta.url) },
  { id: 'br', name: 'Brazil', countries: ["BR"], bbox: [-34, -74, 5.5, -34.5], url: () => new URL('../assets/roads-br.gz.wasm', import.meta.url) },
  { id: 'au', name: 'Australia', countries: ["AU"], bbox: [-44, 112.5, -10, 154], url: () => new URL('../assets/roads-au.gz.wasm', import.meta.url) },
];

/** The region for a place: by its country when known, otherwise the first region whose box holds it; or null. */
export function regionOf(p: { lat: number; lon: number; country?: string }): RoadRegion | null {
  if (p.country) {
    const byCountry = ROAD_REGIONS.find((r) => r.countries.includes(p.country!));
    if (byCountry) return byCountry;
  }
  return ROAD_REGIONS.find((r) => p.lat >= r.bbox[0] && p.lat <= r.bbox[2] && p.lon >= r.bbox[1] && p.lon <= r.bbox[3]) ?? null;
}
