// Where the emissions come from (#1079): the delivered freight of a period opened level by level, client, then mode,
// then lane, then shipment. Two trees that are never added together (rule 10): estimated tonnes (an indicative
// factor, and all hub handling) and measured tonnes (transport on a carrier figure or a team-entered GLEC default),
// split exactly as the decarbonisation programme splits them (decarbon.ts splitEmissions).
//
// No factor or range is defined here: tonnes are carbon.ts's per leg and the range is carbonreport.ts's. Every level
// adds up to the one above it, and both trees to the figures on Analytics → Emissions (tests/logic/emissionflowtest.ts).
import type { Filter } from './analytics';
import { legCo2 } from './carbon';
import { legEstimate, type Est } from './carbonreport';
import type { ShipmentState } from './types';

export type FlowLevel = 'all' | 'client' | 'mode' | 'lane' | 'shipment';
export interface FlowNode {
  /** unique among its siblings: a client id, a mode, `from>to`, or a shipment id */
  id: string;
  level: FlowLevel;
  est: Est;
  /** shipments with emissions under this node; a shipment on two modes counts under each */
  shipments: number;
  /** largest first */
  children: FlowNode[];
}
export interface EmissionFlow {
  estimated: FlowNode;
  measured: FlowNode;
}

interface Build {
  level: FlowLevel;
  est: Est;
  sids: Set<string>;
  kids: Map<string, Build>;
}
const node = (level: FlowLevel): Build => ({ level, est: { kg: 0, lo: 0, hi: 0 }, sids: new Set(), kids: new Map() });
const LEVELS: FlowLevel[] = ['client', 'mode', 'lane', 'shipment'];

function add(root: Build, path: string[], sid: string, e: Est) {
  if (!(e.kg > 0)) return;
  let at = root;
  for (let i = 0; ; i++) {
    at.est.kg += e.kg;
    at.est.lo += e.lo;
    at.est.hi += e.hi;
    at.sids.add(sid);
    if (i === path.length) return;
    let kid = at.kids.get(path[i]);
    if (!kid) at.kids.set(path[i], (kid = node(LEVELS[i])));
    at = kid;
  }
}
const finish = (id: string, b: Build): FlowNode => ({
  id,
  level: b.level,
  est: b.est,
  shipments: b.sids.size,
  children: [...b.kids].map(([k, v]) => finish(k, v)).sort((x, y) => y.est.kg - x.est.kg || x.id.localeCompare(y.id)),
});

/** Emissions of everything delivered in the period, in the scope the Emissions screen uses (carbon.ts `emissions`). */
export function emissionFlow(ships: Iterable<ShipmentState>, f: Pick<Filter, 'from' | 'to' | 'client' | 'mode'>): EmissionFlow {
  const estimated = node('all'),
    measured = node('all');
  for (const s of ships) {
    if (!s.actualDelivery || s.actualDelivery < f.from || s.actualDelivery >= f.to) continue;
    if (f.client && s.plan.clientId !== f.client) continue;
    if (f.mode && !s.modes.includes(f.mode)) continue;
    for (const l of s.legs) {
      const c = legCo2(s, l);
      const path = [s.plan.clientId, l.mode, `${l.from}>${l.to}`, s.id];
      const hub: Est = { kg: c.hubKg, lo: c.hubKg, hi: c.hubKg }; // one factor and no range (carbonreport.ts)
      const e = legEstimate(s, l);
      const move: Est = { kg: c.transportKg, lo: Math.min(c.transportKg, e.lo - c.hubKg), hi: Math.max(c.transportKg, e.hi - c.hubKg) };
      add(c.factor && !c.factor.simulated ? measured : estimated, path, s.id, move);
      add(estimated, path, s.id, hub);
    }
  }
  return { estimated: finish('all', estimated), measured: finish('all', measured) };
}

/** Follows ids down from a node; stops at the first that is not there. */
export function followPath(root: FlowNode, ids: readonly string[]): FlowNode[] {
  const out = [root];
  for (const id of ids) {
    const next = out[out.length - 1].children.find((c) => c.id === id);
    if (!next) break;
    out.push(next);
  }
  return out;
}

export interface FlowBlock {
  /** one node, or the ones too small to draw on their own */
  nodes: FlowNode[];
  kg: number;
  /** top and height, in the units of `height` */
  y: number;
  h: number;
}
/**
 * A column of blocks, each as tall as its share. Nodes that would be shorter than `min` are drawn as one block that
 * keeps their combined height, so the column always adds up to its parent.
 */
export function flowBlocks(parent: FlowNode, height: number, min: number, gap = 2): FlowBlock[] {
  const total = parent.children.reduce((a, c) => a + c.est.kg, 0);
  if (!(total > 0)) return [];
  const small = parent.children.filter((c) => (c.est.kg / total) * height < min);
  const big = small.length > 1 ? parent.children.filter((c) => !small.includes(c)) : parent.children;
  const groups = big.map((c) => [c]);
  if (small.length > 1) groups.push(small);
  const room = height - gap * (groups.length - 1);
  let y = 0;
  return groups.map((nodes) => {
    const kg = nodes.reduce((a, c) => a + c.est.kg, 0);
    const h = (kg / total) * room;
    const b = { nodes, kg, y, h };
    y += h + gap;
    return b;
  });
}
