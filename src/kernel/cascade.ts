// The risk cascade (#834): one node of the stress test lost, and what that touches over time. Pure shaping of the
// stress test's own figures (risk.ts resilienceStress): the nodes that share shipments in flight with the lost node
// are exposed to it, the clients of those shipments behind them, and each exposed node's state on a given day comes
// from the same TTR and TTS as the table. Arithmetic on assumptions and counted cover, not a simulation.
import type { ShipmentState } from './types';
import type { NodeResult, RiskScope } from './risk';

export type CascadeScope = RiskScope | 'client';
export type NodeStatus = 'lost' | 'recovering' | 'drawing' | 'out' | 'recovered';
export const STATUS_LABEL: Record<NodeStatus, string> = {
  lost: 'lost',
  recovering: 'recovering',
  drawing: 'drawing on cover',
  out: 'run out',
  recovered: 'back to normal',
};

export interface CascadeNode {
  key: string;
  scope: CascadeScope;
  subject: string;
  /** 0 the lost node, 1 nodes sharing shipments with it, 2 clients of those shipments */
  hop: 0 | 1 | 2;
  /** shipments in flight it shares with the lost node */
  shared: number;
  /** time to survive, days (null for clients: they follow the nodes they depend on) */
  ttsDays: number | null;
  coverBasis: 'stock cover' | 'assumption' | null;
  /** the day it runs out before recovery, or null when it lasts */
  runsOutDay: number | null;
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
  return { failed, nodes: [failed, ...hop1, ...hop2], edges, shockDays: a.shockDays, ttrDays: a.ttrDays, hidden: ranked.length - shown.length, shipments: through.length };
}

/** A node's state on day `t` after the loss. A client has run out when any node it depends on has. */
export function statusAt(c: Cascade, n: CascadeNode, t: number): NodeStatus {
  if (t >= c.ttrDays) return 'recovered';
  if (n.hop === 0) return t < c.shockDays ? 'lost' : 'recovering';
  if (n.hop === 1) return n.runsOutDay != null && t >= n.runsOutDay ? 'out' : 'drawing';
  const deps = c.edges.filter((e) => e.to === n.key).map((e) => c.nodes.find((x) => x.key === e.from)!);
  return deps.some((d) => d.hop === 1 && statusAt(c, d, t) === 'out') ? 'out' : 'drawing';
}

/** Exposed nodes and clients that have run out by day `t`, first to run out first. */
export function outAt(c: Cascade, t: number): CascadeNode[] {
  return c.nodes.filter((n) => n.hop > 0 && statusAt(c, n, t) === 'out').sort((x, y) => (x.runsOutDay ?? 1e9) - (y.runsOutDay ?? 1e9) || y.shared - x.shared);
}

/** Days worth stopping the scrubber on: the loss, each run-out, the end of the shock, recovery. */
export function keyDays(c: Cascade): number[] {
  const s = new Set<number>([0, c.shockDays, c.ttrDays]);
  for (const n of c.nodes) if (n.runsOutDay != null) s.add(n.runsOutDay);
  return [...s].filter((d) => d >= 0).sort((a, b) => a - b);
}
