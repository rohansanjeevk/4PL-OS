// A practice delivery day for Orders → Trips (#1153, sandbox only): one site, nine road orders for eight drops, enough
// for a few trips with several stops each, one of them meeting a city's no-entry hours. The sample orders run on the
// simulator's lanes, which end at one place each, so they never make a trip with a second stop.
//
// Kept apart from the base book: nothing is added until a person asks for it, the stores, lanes and hours are made up
// and named as practice, the orders carry the source 'sim', and the lanes serve only the practice client. The same day
// always gives the same orders, so asking twice adds nothing.
import { hash } from './ids';
import type { Lane } from './lanes';
import type { Order } from './orders';
import { LOC, SAMPLE_SKUS, type Location } from './ref';
import type { NoEntry } from './roadtime';

const H = 36e5;
const D = 864e5;
const IST = 5.5 * H;
export const PRACTICE_TRIP_SITE = 'PNQ';
const PLACES: [id: string, name: string, lat: number, lon: number][] = [
  ['PRNVM', 'Navi Mumbai store (practice)', 19.03, 73.02],
  ['PRAND', 'Andheri store (practice)', 19.12, 72.86],
  ['PRTHN', 'Thane store (practice)', 19.21, 72.98],
  ['PRSAT', 'Satara store (practice)', 17.69, 74.0],
  ['PRSGL', 'Sangli store (practice)', 16.86, 74.57],
  ['PRKOP', 'Kolhapur store (practice)', 16.7, 74.24],
  ['PRANG', 'Ahilyanagar store (practice)', 19.09, 74.74],
  ['PRCSN', 'Chhatrapati Sambhajinagar store (practice)', 19.88, 75.34],
];
/** What each order carries: kg and cbm. Any two of the three directions together outgrow the biggest truck. */
const DROPS: [place: string, kg: number, cbm: number][] = [
  ['PRNVM', 3600, 14],
  ['PRAND', 2900, 12],
  ['PRAND', 1400, 6],
  ['PRTHN', 3100, 13],
  ['PRSAT', 4200, 17],
  ['PRSGL', 3300, 13],
  ['PRKOP', 3900, 16],
  ['PRANG', 4400, 18],
  ['PRCSN', 4900, 20],
];
export interface PracticeTrips {
  /** midnight in India at the start of the day the trucks leave */
  day: number;
  site: string;
  locations: Location[];
  lanes: Lane[];
  noEntry: NoEntry;
  orders: Order[];
}
/** The practice day after `now`, for a client; null outside the sandbox. */
export function practiceTrips(canSimulate: boolean, now: number, clientId: string, refPrefix = 'PO-PRAC'): PracticeTrips | null {
  const from = LOC[PRACTICE_TRIP_SITE];
  if (!canSimulate || !from) return null;
  const day = Math.floor((now + IST) / D) * D - IST + D;
  const key = new Date(day + IST).toISOString().slice(0, 10);
  const locations = PLACES.map(([id, name, lat, lon]): Location => ({ id, name, code: `IN-${id}`, kind: 'customer', country: 'IN', lat, lon, tz: 'Asia/Kolkata' }));
  const lanes = locations.map((l): Lane => ({ id: `PRAC-${clientId}-${l.id}`.toUpperCase(), label: `Practice road to ${l.name.replace(' (practice)', '')}`, legs: [{ mode: 'road', from: from.id, to: l.id, transitH: 12 }], clients: [clientId] }));
  const skus = SAMPLE_SKUS[clientId] ?? SAMPLE_SKUS.KES;
  const orders = DROPS.map(([destination, weightKg, volumeCbm], i): Order => {
    const id = hash(`practice-trips:${clientId}:${key}:${i}`);
    const [sku, description] = skus[i % skus.length];
    return { id: `O${id.slice(0, 9).toUpperCase()}`, ref: `${refPrefix}-${key.slice(5).replace('-', '')}-${i + 1}`, clientId, origin: from.id, destination, readyAt: day + 5 * H, requiredAt: day + D + 20 * H, incoterm: 'DAP', lines: [{ sku, description, qty: Math.round(weightKg / 25), weightKg, volumeCbm }], weightKg, volumeCbm };
  });
  return {
    day,
    site: from.id,
    locations,
    lanes,
    noEntry: { id: 'practice-mumbai-morning', city: 'Mumbai (practice)', places: ['PRNVM', 'PRAND', 'PRTHN'], days: [1, 2, 3, 4, 5, 6, 7], from: '08:00', to: '12:00', vehicles: ['medium', 'heavy'], source: 'Sample, made up for practice', checkedAt: now, sample: true },
    orders,
  };
}
