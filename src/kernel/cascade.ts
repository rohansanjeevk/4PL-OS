// The risk cascade (#834): one node of the stress test lost, and what that touches over time. Pure shaping of the
// stress test's own figures (risk.ts resilienceStress): the nodes that share shipments in flight with the lost node
// are exposed to it, the clients of those shipments behind them, and each exposed node's state on a given day comes
// from the same TTR and TTS as the table. Arithmetic on assumptions and counted cover, not a simulation.
//
// A supplier on the supplier map (#1033) can be the node lost too: what depends on it is the order lines not yet
// handed over at the tier 1 sites it supplies, the sites that receive them and their client. Survival there comes only
// from recorded stock cover (inventory.ts); the assumed cover is never used, and a node with none says so.
import type { ShipmentState } from './types';
import type { NodeResult, RiskScope } from './risk';
import type { Position } from './inventory';
import { isTier1, tier1Site, walkDown, type Stake, type SupplyMap } from './suppliers';

export type CascadeScope = RiskScope | 'client';
export type NodeStatus = 'lost' | 'recovering' | 'drawing' | 'out' | 'recovered' | 'unknown';
export const STATUS_LABEL: Record<NodeStatus, string> = {
  lost: 'lost',
  recovering: 'recovering',
  drawing: 'drawing on cover',
  out: 'run out',
  recovered: 'back to normal',
  unknown: 'cover not recorded',
};

export interface CascadeNode {
  key: string;
  scope: CascadeScope;
  subject: string;
  /** 0 the lost node, 1 nodes sharing shipments with it, 2 clients of those shipments */
  hop: 0 | 1 | 2;
  /** shipments in flight it shares with the lost node; order lines when a supplier is lost */
  shared: number;
  /** time to survive, days (null for clients: they follow the nodes they depend on) */
  ttsDays: number | null;
  coverBasis: 'stock cover' | 'assumption' | null;
  /** the day it runs out before recovery, or null when it lasts */
  runsOutDay: number | null;
  /** a supplier lost: the items this node needs from it, and how many have no stock cover on record */
  items?: number;
  unrecorded?: number;
}
/** An order line that depends on a lost supplier. */
export interface CascadeLine {
  id: string;
  kind: Stake['kind'];
  ref: string;
  sku: string;
  qty: number;
  handover: number;
  /** node keys: the tier 1 site it ships from and the site that receives it */
  tier1: string;
  site: string;
  /** days of cover from stock at the receiving site, with its range; absent when not recorded */
  coverD?: number;
  coverLoD?: number;
  coverHiD?: number;
}
export interface CascadeEdge {
  from: string;
  to: string;
  shipments: number;
}
export interface Cascade {
  failed: CascadeNode;
  nodes: CascadeNode[];
  edges: CascadeEdge[];
  shockDays: number;
  ttrDays: number;
  /** exposed nodes left out of the picture to keep it readable (still counted) */
  hidden: number;
  /** shipments in flight through the lost node */
  shipments: number;
  /** what the counts on nodes and edges are of */
  unit: 'shipments' | 'order lines';
  /** the order lines behind a lost supplier, first planned hand-over first */
  lines?: CascadeLine[];
}

/** The nodes a shipment passes, with the keys resilienceNodes uses. */
export function nodeKeys(s: ShipmentState): Set<string> {
  const k = new Set<string>([`lane:${s.plan.origin}→${s.plan.destination}`]);
  for (const l of s.legs) {
    if (l.partyId) k.add(`carrier:${l.partyId}`);
    k.add(`site:${l.from}`);
    k.add(`site:${l.to}`);
  }
  return k;
}

const split = (key: string) => {
  const i = key.indexOf(':');
  return { scope: key.slice(0, i) as RiskScope, subject: key.slice(i + 1) };
};

export function cascade(failedKey: string, ships: Iterable<ShipmentState>, results: NodeResult[], a: { shockDays: number; ttrDays: number }, max = 18): Cascade | null {
  const res = new Map(results.map((r) => [r.node.key, r]));
  const f = res.get(failedKey);
  if (!f) return null;
  const through: { s: ShipmentState; keys: Set<string> }[] = [];
  for (const s of ships) {
    if (s.actualDelivery) continue;
    const keys = nodeKeys(s);
    if (keys.has(failedKey)) through.push({ s, keys });
  }
  const shared = new Map<string, number>();
  for (const t of through) for (const k of t.keys) if (k !== failedKey) shared.set(k, (shared.get(k) ?? 0) + 1);
  const ranked = [...shared.entries()].filter(([k]) => res.has(k)).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1));
  const shown = ranked.slice(0, max);
  const node = (key: string, hop: 0 | 1, n: number): CascadeNode => {
    const r = res.get(key)!;
    const { scope, subject } = split(key);
    return { key, scope, subject, hop, shared: n, ttsDays: r.ttsDays, coverBasis: r.node.coverBasis, runsOutDay: r.ttsDays < a.ttrDays ? r.ttsDays : null };
  };
  const failed = node(failedKey, 0, through.length);
  const hop1 = shown.map(([k, n]) => node(k, 1, n));
  const shownKeys = new Set(hop1.map((n) => n.key));
  const clients = new Map<string, number>();
  const toClient = new Map<string, number>();
  for (const t of through) {
    const c = t.s.plan.clientId;
    clients.set(c, (clients.get(c) ?? 0) + 1);
    for (const k of t.keys) if (shownKeys.has(k)) toClient.set(`${k}|${c}`, (toClient.get(`${k}|${c}`) ?? 0) + 1);
  }
  const hop2: CascadeNode[] = [...clients.entries()].sort((x, y) => y[1] - x[1]).map(([c, n]) => ({ key: `client:${c}`, scope: 'client', subject: c, hop: 2, shared: n, ttsDays: null, coverBasis: null, runsOutDay: null }));
  const edges: CascadeEdge[] = [
    ...hop1.map((n) => ({ from: failedKey, to: n.key, shipments: n.shared })),
    ...[...toClient.entries()].map(([k, n]) => {
      const i = k.lastIndexOf('|');
      return { from: k.slice(0, i), to: `client:${k.slice(i + 1)}`, shipments: n };
    }),
  ];
  // a client none of whose shipments pass a shown node still hangs off the lost node
  for (const c of hop2) if (!edges.some((e) => e.to === c.key)) edges.push({ from: failedKey, to: c.key, shipments: c.shared });
  return { failed, nodes: [failed, ...hop1, ...hop2], edges, shockDays: a.shockDays, ttrDays: a.ttrDays, hidden: ranked.length - shown.length, shipments: through.length, unit: 'shipments' };
}

export const supplierKey = (ref: string) => `supplier:${ref}`;
/** The suppliers that can be the node lost: those the map records behind a tier 1 site, and those tier 1 sites. */
export function cascadeSuppliers(map: SupplyMap): string[] {
  const out = new Set<string>();
  for (const n of map.nodes.keys())
    for (const r of walkDown(map, n)) {
      out.add(n);
      out.add(r.tier1);
    }
  return [...out].sort();
}

const DAY = 864e5;
/**
 * A supplier lost from `now`: the suppliers between it and the tier 1 sites, the order lines due to be handed over
 * there before it is back (those already overdue included), the sites that receive them and the client. `held` is
 * suppliers.ts `stakes`. A node survives as long as the lowest recorded cover among the items it needs.
 */
export function supplierCascade(ref: string, map: SupplyMap, held: Map<string, Stake[]>, positions: readonly Position[], a: { shockDays: number; ttrDays: number; now: number }, max = 18): Cascade | null {
  const client = isTier1(ref) ? ref.slice(0, ref.indexOf('|')) : map.nodes.get(ref)?.clientId;
  if (!client) return null;
  const pos = new Map(positions.map((p) => [`${p.site}|${p.sku}`, p]));
  const lines: CascadeLine[] = [];
  // the lines and items behind each exposed node, and the lines each join carries
  const nodeLines = new Map<string, { site: string | null; lines: number; skus: Set<string> }>();
  const joins = new Map<string, CascadeEdge>();
  const touch = (key: string, site: string | null) => {
    const n = nodeLines.get(key) ?? { site, lines: 0, skus: new Set<string>() };
    nodeLines.set(key, n);
    return n;
  };
  const join = (from: string, to: string, n: number) => {
    const k = `${from}>${to}`;
    const e = joins.get(k) ?? { from, to, shipments: 0 };
    e.shipments += n;
    joins.set(k, e);
  };
  for (const r of walkDown(map, ref)) {
    const mine: CascadeLine[] = [];
    for (const s of held.get(r.tier1) ?? []) {
      if (s.handover >= a.now + a.ttrDays * DAY) continue;
      for (const l of s.lines) {
        if (r.skus && !r.skus.has(l.sku)) continue;
        const p = pos.get(`${l.site ?? ''}|${l.sku}`);
        mine.push({
          id: s.id, kind: s.kind, ref: s.ref, sku: l.sku, qty: l.qty, handover: s.handover, tier1: supplierKey(r.tier1), site: `site:${l.site ?? ''}`,
          ...(p?.coverD != null ? { coverD: p.coverD, ...(p.coverLoD != null ? { coverLoD: p.coverLoD } : {}), ...(p.coverHiD != null ? { coverHiD: p.coverHiD } : {}) } : {}),
        });
      }
    }
    // the chain down to the tier 1 site is drawn even when nothing is waiting there now
    for (const [i, x] of r.path.entries()) {
      if (i === 0) continue;
      const n = touch(supplierKey(x), isTier1(x) ? tier1Site(x) : null);
      n.lines += mine.length;
      for (const l of mine) n.skus.add(l.sku);
      join(supplierKey(r.path[i - 1]), supplierKey(x), mine.length);
    }
    for (const l of mine) {
      const n = touch(l.site, l.site.slice(5));
      n.lines++;
      n.skus.add(l.sku);
      join(l.tier1, l.site, 1);
      join(l.site, `client:${client}`, 1);
    }
    lines.push(...mine);
  }
  lines.sort((x, y) => x.handover - y.handover || (x.ref < y.ref ? -1 : x.ref > y.ref ? 1 : 0));
  const hop1 = [...nodeLines.entries()].map(([key, n]): CascadeNode => {
    const { scope, subject } = split(key);
    const cover = [...n.skus].map((sku) => (n.site == null ? undefined : pos.get(`${n.site}|${sku}`)?.coverD)).filter((d): d is number => d != null);
    const tts = cover.length ? Math.min(...cover) : null;
    return {
      key, scope, subject, hop: 1, shared: n.lines, ttsDays: tts, coverBasis: tts == null ? null : 'stock cover',
      runsOutDay: tts != null && tts < a.ttrDays ? tts : null, items: n.skus.size, unrecorded: n.skus.size - cover.length,
    };
  });
  // suppliers always stay in the picture; then the sites that run out first, those with cover not recorded, the rest
  const rank = (n: CascadeNode) => (n.scope === 'supplier' ? 0 : n.runsOutDay != null ? 1 : n.unrecorded ? 2 : 3);
  hop1.sort((x, y) => rank(x) - rank(y) || (x.runsOutDay ?? 0) - (y.runsOutDay ?? 0) || y.shared - x.shared || (x.key < y.key ? -1 : 1));
  const shown = hop1.slice(0, max);
  const failed: CascadeNode = { key: supplierKey(ref), scope: 'supplier', subject: ref, hop: 0, shared: lines.length, ttsDays: null, coverBasis: null, runsOutDay: null };
  const nodes = [failed, ...shown];
  if (lines.length) nodes.push({ key: `client:${client}`, scope: 'client', subject: client, hop: 2, shared: lines.length, ttsDays: null, coverBasis: null, runsOutDay: null });
  const keys = new Set(nodes.map((n) => n.key));
  const edges = [...joins.values()].filter((e) => keys.has(e.from) && keys.has(e.to));
  return { failed, nodes, edges, shockDays: a.shockDays, ttrDays: a.ttrDays, hidden: hop1.length - shown.length, shipments: new Set(lines.filter((l) => l.kind === 'shipment').map((l) => l.id)).size, unit: 'order lines', lines };
}

/** A node's state on day `t` after the loss. A client has run out when any node it depends on has. */
export function statusAt(c: Cascade, n: CascadeNode, t: number): NodeStatus {
  if (t >= c.ttrDays) return 'recovered';
  if (n.hop === 0) return t < c.shockDays ? 'lost' : 'recovering';
  if (n.hop === 1) return n.runsOutDay != null && t >= n.runsOutDay ? 'out' : n.unrecorded || n.items === 0 ? 'unknown' : 'drawing';
  const deps = c.edges.filter((e) => e.to === n.key).map((e) => c.nodes.find((x) => x.key === e.from)!);
  const st = deps.map((d) => (d.hop === 1 ? statusAt(c, d, t) : null));
  return st.includes('out') ? 'out' : st.includes('unknown') ? 'unknown' : 'drawing';
}

/** Exposed nodes and clients that have run out by day `t`, first to run out first. */
export function outAt(c: Cascade, t: number): CascadeNode[] {
  return c.nodes.filter((n) => n.hop > 0 && statusAt(c, n, t) === 'out').sort((x, y) => (x.runsOutDay ?? 1e9) - (y.runsOutDay ?? 1e9) || y.shared - x.shared);
}

/** The cascade table's queues for the day shown (#2090): needs attention is a node that has run out
 * or whose cover is not recorded, by the same `statusAt` state each row states. Run out, cover not
 * recorded, drawing on cover and lost/recovering/back to normal partition the nodes. */
export type CascadeNodeQueue = 'attention' | 'out' | 'unknown' | 'drawing' | 'other' | 'all';
export function filterCascadeNodes(c: Cascade, queue: CascadeNodeQueue, t: number): CascadeNode[] {
  if (queue === 'all') return c.nodes;
  return c.nodes.filter((n) => {
    const s = statusAt(c, n, t);
    return queue === 'attention' ? s === 'out' || s === 'unknown' : queue === 'other' ? s === 'lost' || s === 'recovering' || s === 'recovered' : s === queue;
  });
}

/** Days worth stopping the scrubber on: the loss, each run-out, the end of the shock, recovery. */
export function keyDays(c: Cascade): number[] {
  const s = new Set<number>([0, c.shockDays, c.ttrDays]);
  for (const n of c.nodes) if (n.runsOutDay != null) s.add(n.runsOutDay);
  return [...s].filter((d) => d >= 0).sort((a, b) => a - b);
}
