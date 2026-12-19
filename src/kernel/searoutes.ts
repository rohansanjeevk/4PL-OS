// Sea distances between ports (#446): the one place carbon, the globe and the Lanes map get how far a sea leg sails.
//
//   network    the port pair is in the route table (src/assets/seakm.ts, made by scripts/gen-searoutes.mjs): the
//              shortest sailing distance on Eurostat SeaRoute's maritime network, through Suez, Malacca and the
//              other straits, straightened wherever a straight line stays off land. With avoidSuez, the route
//              around the Cape of Good Hope for a pair whose shortest route takes the canal
//   drawn      not in the table, but one of the hand-drawn port pairs (SEA_DRAWN below): the length of its waypoints
//   straight   neither: the great-circle distance between the ports. Ships sail further than this, so it is
//              an underestimate, and the leg says so
//
// A port is matched to the table by its UN/LOCODE (the catalogue's code), so a port added under Master data with a
// code in the table gets its real distance too. Add a port to the generator and rebuild to cover a new pair.
// The paths themselves are large, so only the screens that draw them load them (src/assets/seapaths.ts, given to
// geo.ts with setSeaPaths); the distances here are small and always available.
import { LOC } from './ref';
import { SEA_CAPE_KM, SEA_KM, SEA_PORTS } from '../assets/seakm';

export type SeaSource = 'network' | 'drawn' | 'straight';
export const SEA_SOURCE_LABEL: Record<SeaSource, string> = {
  network: 'sailing route on a maritime network',
  drawn: 'hand-drawn sailing route',
  straight: 'straight line between the ports (ships sail further)',
};

/** Waypoints [lat, lon] between pairs of ports drawn by hand before the route table, in sailing order. */
export const SEA_DRAWN: Record<string, [number, number][]> = {
  'CNSHA>INNSA': [[30.5, 122.8], [25, 120], [21, 116.5], [13, 112], [6, 107], [1.3, 104.3], [2.5, 101.3], [5.8, 97], [5.6, 88], [5.5, 80.5], [7.5, 76.5], [13, 73.5], [18.5, 72.3]],
  'INNSA>NLRTM': [[18.5, 72], [15, 62], [12.8, 51.5], [12.3, 45], [12.6, 43.4], [16, 41.2], [21, 38], [27, 34.3], [29.9, 32.55], [31.4, 32.3], [33.5, 28], [35.5, 20], [37.3, 11.2], [37.8, 5], [36.5, -1.5], [35.95, -5.6], [36.7, -9.6], [42.6, -10.2], [47.5, -7], [49.6, -3.5], [51, 1.5], [51.95, 3.4]],
  'AEJEA>INMUN': [[25.6, 55], [26.5, 56.5], [25, 58.5], [23.5, 63], [22.6, 68.6]],
  'SGSIN>INMAA': [[1.2, 103.6], [2.5, 101.3], [5.8, 97], [8, 92], [11.5, 84], [13, 80.7]],
};

export interface SeaLeg {
  km: number;
  source: SeaSource;
  /** whether the route passes the Suez Canal; null when not known (not from the network) */
  suez: boolean | null;
  /** true when the route goes round the Cape because the canal was avoided */
  cape: boolean;
}
export interface SeaOptions {
  /** take the route around the Cape of Good Hope where the shortest route passes the Suez Canal */
  avoidSuez?: boolean;
}

const IDX = new Map(SEA_PORTS.map(([code], i) => [code, i]));
const N = SEA_PORTS.length;
/** The place of the pair (i, j), i < j, in SEA_KM. */
const pairAt = (i: number, j: number) => i * N - (i * (i + 1)) / 2 + (j - i - 1);

/** The route table's code for a catalogue place, or null when it is not a port in the table. */
export function seaCode(id: string): string | null {
  const l = LOC[id];
  if (!l || l.kind !== 'port') return null;
  if (IDX.has(l.code)) return l.code;
  return IDX.has(id) ? id : null;
}

/** The route table's key ("A>B", A before B) and whether the leg sails it backwards; null when not both in the table. */
export function seaKey(from: string, to: string): { key: string; reverse: boolean; at: number } | null {
  const a = seaCode(from),
    b = seaCode(to);
  if (!a || !b || a === b) return null;
  const reverse = a > b;
  const [x, y] = reverse ? [b, a] : [a, b];
  const at = pairAt(IDX.get(x)!, IDX.get(y)!);
  return SEA_KM[at] > 0 ? { key: `${x}>${y}`, reverse, at } : null;
}

const R = Math.PI / 180;
const gcKm = (aLat: number, aLon: number, bLat: number, bLon: number) => {
  const x = Math.sin(((bLat - aLat) * R) / 2) ** 2 + Math.cos(aLat * R) * Math.cos(bLat * R) * Math.sin(((bLon - aLon) * R) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, x)));
};

/** The hand-drawn waypoints between two places in sailing order, or null. */
export function drawnWay(from: string, to: string): [number, number][] | null {
  const fwd = SEA_DRAWN[`${from}>${to}`];
  if (fwd) return fwd;
  const rev = SEA_DRAWN[`${to}>${from}`];
  return rev ? [...rev].reverse() : null;
}

/** How far a sea leg sails, km, and where that figure comes from. 0 for a leg that does not move or a place not on record. */
export function seaLeg(from: string, to: string, opts: SeaOptions = {}): SeaLeg {
  const A = LOC[from],
    B = LOC[to];
  if (!A || !B || from === to) return { km: 0, source: 'straight', suez: null, cape: false };
  const k = seaKey(from, to);
  if (k) {
    const capeKm = SEA_CAPE_KM[k.at];
    const suez = capeKm != null;
    if (opts.avoidSuez && suez) return { km: capeKm, source: 'network', suez: false, cape: true };
    return { km: SEA_KM[k.at], source: 'network', suez, cape: false };
  }
  const way = drawnWay(from, to);
  if (way) {
    const pts: [number, number][] = [[A.lat, A.lon], ...way, [B.lat, B.lon]];
    let km = 0;
    for (let i = 1; i < pts.length; i++) km += gcKm(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
    return { km: Math.round(km), source: 'drawn', suez: null, cape: false };
  }
  return { km: Math.round(gcKm(A.lat, A.lon, B.lat, B.lon)), source: 'straight', suez: null, cape: false };
}

/** Sailing distance of a sea leg, km (see seaLeg for where it comes from). */
export const seaKm = (from: string, to: string, opts: SeaOptions = {}) => seaLeg(from, to, opts).km;

/** Waypoints [lat, lon] between the two ports from a table of paths (seapaths.ts), in sailing order; null when the pair is not in it. */
export function networkWay(from: string, to: string, paths: Record<string, number[]>, opts: SeaOptions = {}): [number, number][] | null {
  const k = seaKey(from, to);
  if (!k) return null;
  const flat = (opts.avoidSuez && paths[`${k.key}|cape`]) || paths[k.key];
  if (!flat) return null;
  const way: [number, number][] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) way.push([flat[i], flat[i + 1]]);
  return k.reverse ? way.reverse() : way;
}
