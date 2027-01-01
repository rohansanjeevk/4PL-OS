// Rankings among peers (#207): each lane, carrier and client ranked against like-for-like peers on a measure,
// as a percentile with a range.
//
//   peers       lanes: other lanes of the same mode and trade (origin and destination country); when fewer than
//               3 lanes share the trade, the lanes of the same mode. Carriers: other carriers in the same mode.
//               A carrier on a lane: the other carriers on that lane in that mode, so a carrier that leads on one
//               lane and trails on another shows both. Clients: all clients
//   percentile  the share of the other peers it does better than (ties count half), from 0 (the worst) to 100
//               (the best), in the measure's own direction. A group needs at least 3 peers with a value
//   range       the percentile worked out 200 times over values each peer could plausibly have had, and the
//               range is the 10th to 90th of those. For a rate the value is drawn from what its shipments allow
//               (a beta draw from the successes and failures plus one each), so 2 of 2 on time is not taken as
//               a certain 100%; for a median or a ratio each peer's shipments are drawn again with replacement.
//               Few shipments mean a wide range; they are shown, not hidden
//   measures    rates, medians and ratios that have a better direction; totals rank by size, not performance,
//               and are left out
import type { Row } from './metrics';
import { LOC } from './ref';
import { MEASURE, MEASURES } from './metrics';

export const DRAWS = 200;
export const MIN_PEERS = 3;
export type PeerKind = 'lane' | 'carrier' | 'carrierLane' | 'client';
export const RANKABLE = MEASURES.filter((m) => m.better && (m.kind === 'rate' || m.kind === 'median' || m.kind === 'ratio')).map((m) => m.id);

const laneOf = (r: Row) => `${r.s.plan.origin}>${r.s.plan.destination}`;
const tradeOf = (r: Row) => `${LOC[r.s.plan.origin]?.country ?? '?'}>${LOC[r.s.plan.destination]?.country ?? '?'}`;
interface Member {
  key: string; // the thing ranked
  group: string; // its peer group
  groupLabel: string;
  rows: Row[];
}
function members(rows: Row[], kind: PeerKind): Member[] {
  const by = new Map<string, Member>();
  const add = (key: string, group: string, groupLabel: string, r: Row) => {
    const id = `${group}|${key}`;
    const m = by.get(id) ?? { key, group, groupLabel, rows: [] };
    m.rows.push(r);
    by.set(id, m);
  };
  if (kind === 'lane') {
    const lanesInTrade = new Map<string, Set<string>>();
    for (const r of rows) {
      const g = `${r.mode}|${tradeOf(r)}`;
      lanesInTrade.set(g, (lanesInTrade.get(g) ?? new Set()).add(laneOf(r)));
    }
    for (const r of rows) {
      const wide = (lanesInTrade.get(`${r.mode}|${tradeOf(r)}`)?.size ?? 0) < MIN_PEERS;
      add(laneOf(r), wide ? r.mode : `${r.mode}|${tradeOf(r)}`, wide ? `${r.mode} lanes` : `${r.mode} lanes, ${tradeOf(r).replace('>', ' → ')}`, r);
    }
  } else if (kind === 'carrier') for (const r of rows) add(r.carrier, r.mode, `${r.mode} carriers`, r);
  else if (kind === 'carrierLane') for (const r of rows) add(r.carrier, `${r.mode}|${laneOf(r)}`, laneOf(r), r);
  else for (const r of rows) add(r.s.plan.clientId, 'all', 'all clients', r);
  return [...by.values()].filter((m) => m.key);
}

/** The percentile of each value among the others, 100 the best. */
function percentiles(values: (number | null)[], better: 'high' | 'low'): (number | null)[] {
  const vals = values.filter((v): v is number => v != null);
  return values.map((v) => {
    if (v == null || vals.length < MIN_PEERS) return null;
    let beat = 0;
    for (const o of vals) beat += better === 'high' ? (v > o ? 1 : v === o ? 0.5 : 0) : v < o ? 1 : v === o ? 0.5 : 0;
    beat -= 0.5; // itself, counted as a tie
    return (100 * beat) / (vals.length - 1);
  });
}
export interface Ranking {
  kind: PeerKind;
  key: string;
  group: string;
  groupLabel: string;
  peers: number; // others in the group with a value
  n: number;
  value: number;
  pct: number;
  lo: number;
  hi: number;
}
const q = (a: number[], p: number) => {
  const s = [...a].sort((x, y) => x - y);
  const i = (s.length - 1) * p;
  return s[Math.floor(i)] + (s[Math.ceil(i)] - s[Math.floor(i)]) * (i - Math.floor(i));
};
/** Every member of every peer group with at least MIN_PEERS values, ranked on one measure. */
export function rank(rows: Row[], kind: PeerKind, measureId: string, draws = DRAWS, seed = 7): Ranking[] {
  const m = MEASURE[measureId];
  if (!m?.better) return [];
  let s = seed >>> 0;
  const rnd = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // a gamma draw (Marsaglia and Tsang), for the beta draw of a rate
  const normal = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
  const gamma = (k: number): number => {
    if (k < 1) return gamma(k + 1) * Math.pow(rnd(), 1 / k);
    const d = k - 1 / 3,
      c = 1 / Math.sqrt(9 * d);
    for (;;) {
      const x = normal(),
        v = Math.pow(1 + c * x, 3);
      if (v > 0 && Math.log(1 - rnd()) < 0.5 * x * x + d - d * v + d * Math.log(v)) return d * v;
    }
  };
  const beta = (a: number, b: number) => {
    const x = gamma(a);
    return x / (x + gamma(b));
  };
  const groups = new Map<string, Member[]>();
  for (const x of members(rows, kind)) groups.set(x.group, [...(groups.get(x.group) ?? []), x]);
  const out: Ranking[] = [];
  for (const g of groups.values()) {
    const cells = g.map((x) => m.calc(x.rows));
    const values = cells.map((c) => c.value);
    if (values.filter((v) => v != null).length < MIN_PEERS) continue;
    const pct = percentiles(values, m.better);
    const boot: number[][] = g.map(() => []);
    for (let d = 0; d < draws; d++) {
      const vs = g.map((x, i) => {
        const c = cells[i];
        if (m.kind === 'rate') return c.value == null || !c.n ? null : beta(c.value * c.n + 1, (1 - c.value) * c.n + 1);
        const draw = new Array<Row>(x.rows.length);
        for (let i = 0; i < x.rows.length; i++) draw[i] = x.rows[Math.floor(rnd() * x.rows.length)];
        return m.calc(draw).value;
      });
      percentiles(vs, m.better).forEach((p, i) => p != null && boot[i].push(p));
    }
    g.forEach((x, i) => {
      if (values[i] == null || pct[i] == null || boot[i].length < draws / 2) return;
      out.push({ kind, key: x.key, group: x.group, groupLabel: x.groupLabel, peers: values.filter((v) => v != null).length - 1, n: x.rows.length, value: values[i]!, pct: pct[i]!, lo: q(boot[i], 0.1), hi: q(boot[i], 0.9) });
    });
  }
  return out.sort((a, b) => a.group.localeCompare(b.group) || b.pct - a.pct);
}
export type RankingQueue = 'bottom' | 'middle' | 'top' | 'all';
/** The rankings in one queue (#1954): the bottom quarter (percentile under 25), the middle half
 *  (25 to under 75), the top quarter (75 and over), or all, using the same percentile each
 *  ranking row states, where 100 is the best of its group. Order is kept. */
export function filterRankings<T extends Pick<Ranking, 'pct'>>(rankings: T[], queue: RankingQueue): T[] {
  if (queue === 'all') return rankings;
  return rankings.filter((r) => (queue === 'bottom' ? r.pct < 25 : queue === 'top' ? r.pct >= 75 : r.pct >= 25 && r.pct < 75));
}
/** For one carrier, its standing on each lane it runs: where it leads and where it trails. */
export function carrierAcrossLanes(rows: Row[], carrier: string, measureId: string): Ranking[] {
  return rank(rows, 'carrierLane', measureId).filter((r) => r.key === carrier).sort((a, b) => b.pct - a.pct);
}
