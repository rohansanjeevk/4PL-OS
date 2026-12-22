import type { Lane } from './lanes';
import { ROAD_KM, ROAD_KM_SOURCE } from './roadkm.gen';
import { LOC } from './ref';

// The simulator's own lanes: the sample routes the sandbox plans, quotes and simulates on (#370). They are sample
// data, so only the sandbox lists them; a live workspace starts with none and uses the lanes its team defines
// (REF_LANE_SET, kernel/lanes.ts). Nothing outside the simulator and the lane book should import this file.

/** A sample lane, with the simulator's share of traffic and the sample clients it simulates on it. `shippers` only
 *  steers the simulator; the lane itself is open to every client (no `clients`). */
export interface SampleLane extends Lane {
  weight: number;
  shippers: string[];
}

/** Road km between two places on record: routed on the road network where it covers both (#458, #536, the
 * generated table in roadkm.gen.ts), otherwise the great-circle distance times a road factor of 1.3. */
export const km = (a: string, b: string) => {
  if (a === b) return 0;
  const routed = ROAD_KM[a < b ? `${a}|${b}` : `${b}|${a}`];
  if (routed != null) return routed;
  const A = LOC[a],
    B = LOC[b];
  const r = Math.PI / 180;
  const x = Math.sin(((B.lat - A.lat) * r) / 2) ** 2 + Math.cos(A.lat * r) * Math.cos(B.lat * r) * Math.sin(((B.lon - A.lon) * r) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(x)) * 1.3; // road factor
};
/** Whether km(a, b) was routed on the road network or estimated, in words, for screens that show a road distance. */
export const kmBasis = (a: string, b: string): { routed: boolean; note: string } =>
  a !== b && ROAD_KM[a < b ? `${a}|${b}` : `${b}|${a}`] != null ? { routed: true, note: `Road km ${ROAD_KM_SOURCE}` } : { routed: false, note: 'Road km estimated as the straight line × 1.3' };
const roadH = (a: string, b: string) => Math.max(5, (km(a, b) / 420) * 24);

export const PROFILES: SampleLane[] = [
  { id: 'IMP_OCEAN_CN', label: 'Import ocean CN→IN', weight: 16, shippers: ['KES', 'VEL'], legs: [
    { mode: 'ocean', from: 'CNSHA', to: 'INNSA', transitH: 15 * 24, customs: true },
    { mode: 'road', from: 'INNSA', to: 'BHW', transitH: roadH('INNSA', 'BHW') },
  ] },
  { id: 'EXP_OCEAN_EU', label: 'Export ocean IN→EU', weight: 14, shippers: ['VEL', 'NWA', 'KES'], legs: [
    { mode: 'road', from: 'PNQ', to: 'INNSA', transitH: roadH('PNQ', 'INNSA') },
    { mode: 'ocean', from: 'INNSA', to: 'NLRTM', transitH: 24 * 24, customs: true },
    { mode: 'road', from: 'NLRTM', to: 'DUS', transitH: 7 },
  ] },
  { id: 'EXP_AIR_EU', label: 'Export air IN→EU', weight: 10, shippers: ['AUR', 'NWA'], legs: [
    { mode: 'road', from: 'CHN', to: 'MAA', transitH: 5 },
    { mode: 'air', from: 'MAA', to: 'FRA', transitH: 30, customs: true },
    { mode: 'road', from: 'FRA', to: 'DUS', transitH: 6 },
  ] },
  { id: 'EXP_AIR_US', label: 'Export air IN→US', weight: 8, shippers: ['AUR'], legs: [
    { mode: 'road', from: 'PNQ', to: 'BOM', transitH: 6 },
    { mode: 'air', from: 'BOM', to: 'JFK', transitH: 40, customs: true },
    { mode: 'road', from: 'JFK', to: 'NWK', transitH: 5 },
  ] },
  { id: 'IMP_OCEAN_AE', label: 'Import ocean AE→IN', weight: 8, shippers: ['KES', 'VEL'], legs: [
    { mode: 'ocean', from: 'AEJEA', to: 'INMUN', transitH: 5 * 24, customs: true },
    { mode: 'road', from: 'INMUN', to: 'GGN', transitH: roadH('INMUN', 'GGN') },
  ] },
  { id: 'IMP_OCEAN_SG', label: 'Import ocean SG→IN', weight: 8, shippers: ['KES', 'NWA'], legs: [
    { mode: 'ocean', from: 'SGSIN', to: 'INMAA', transitH: 6 * 24, customs: true },
    { mode: 'road', from: 'INMAA', to: 'BLR', transitH: roadH('INMAA', 'BLR') },
  ] },
  { id: 'DOM_FTL_N', label: 'Domestic FTL west→north', weight: 14, shippers: ['KES', 'NWA', 'VEL'], legs: [
    { mode: 'road', from: 'BHW', to: 'GGN', transitH: roadH('BHW', 'GGN') },
  ] },
  { id: 'DOM_FTL_S', label: 'Domestic FTL south', weight: 10, shippers: ['KES', 'VEL', 'AUR'], legs: [
    { mode: 'road', from: 'CHN', to: 'BLR', transitH: roadH('CHN', 'BLR') },
  ] },
  { id: 'DC_FLOW', label: 'DC stock → north DC', weight: 8, shippers: ['NWA', 'KES'], legs: [
    { mode: 'warehouse', from: 'BHW', to: 'BHW', transitH: 0, dwellH: 4 * 24 },
    { mode: 'road', from: 'BHW', to: 'GGN', transitH: roadH('BHW', 'GGN') },
  ] },
];
