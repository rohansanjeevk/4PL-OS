// Projection snapshots (#100): replay only what can have changed.
//
// A delivered shipment's state no longer depends on the clock: no milestone is pending, so nothing is carried
// forward and its status is fixed. Its state changes only when an event about it arrives. A snapshot keeps the
// folded state of each delivered shipment with the number of its events and the id of the last one; the next
// projection reuses that state when both still match and folds everything else afresh. The event log stays the
// source of truth: a snapshot is derived, held in memory, and rebuilt from scratch whenever the learned
// configuration changes. `projectFrom(snapshot, events, now)` gives the same map as `project(events, now)`.
import type { KernelEvent, ShipmentState } from './types';
import { foldShipment } from './projector';
import { active, type LearnedConfig } from './config';

export interface Snapshot {
  at: number;
  cfg: LearnedConfig;
  /** delivered shipments only: their state does not depend on the clock */
  folded: Map<string, { n: number; last: string; state: ShipmentState }>;
  /** every shipment folded at `at` (#675): an undelivered one is reused only at the same clock, so an
   *  append about one shipment refolds that shipment alone and every other state keeps its identity */
  cache: Map<string, { n: number; last: string; hash: number; at: number; state: ShipmentState }>;
}

const idsHash = (evs: KernelEvent[]) => {
  let h = 0x811c9dc5;
  for (const e of evs) {
    h = Math.imul(h ^ (e.recordedAt | 0), 0x01000193);
    h = Math.imul(h ^ (e.id.length * 131 + (e.id.charCodeAt(0) || 0) * 17 + (e.id.charCodeAt(e.id.length - 1) || 0)), 0x01000193);
  }
  return h >>> 0;
};

function group(events: KernelEvent[]) {
  const byShip = new Map<string, KernelEvent[]>();
  for (const e of events) {
    let a = byShip.get(e.shipmentId);
    if (!a) byShip.set(e.shipmentId, (a = []));
    a.push(e);
  }
  return byShip;
}

/** Project, reusing delivered shipments from the snapshot whose events have not changed; returns the map and the next snapshot. */
export function projectWith(snap: Snapshot | null, events: KernelEvent[], now: number, cfg?: LearnedConfig): { ships: Map<string, ShipmentState>; snap: Snapshot; reused: number } {
  const c = cfg ?? active();
  const prev = snap && snap.cfg === c ? snap.cache : null;
  const out = new Map<string, ShipmentState>();
  const folded: Snapshot['folded'] = new Map();
  const cache: Snapshot['cache'] = new Map();
  let reused = 0;
  for (const [id, evs] of group(events)) {
    const last = evs[evs.length - 1].id;
    const hash = idsHash(evs);
    const p = prev?.get(id);
    let s: ShipmentState | null;
    // same events (count, last id and the id hash, so a mid-list replacement counts) and, for a
    // shipment still moving, the same clock: the fold is a pure function of those, so reuse is exact
    if (p && p.n === evs.length && p.last === last && p.hash === hash && (p.state.actualDelivery || p.at === now)) {
      s = p.state;
      reused++;
    } else s = foldShipment(id, evs, now, c);
    if (!s) continue;
    out.set(id, s);
    cache.set(id, { n: evs.length, last, hash, at: now, state: s });
    if (s.actualDelivery) folded.set(id, { n: evs.length, last, state: s });
  }
  return { ships: out, snap: { at: now, cfg: c, folded, cache }, reused };
}
export const snapshot = (events: KernelEvent[], now: number, cfg?: LearnedConfig) => projectWith(null, events, now, cfg).snap;
export const projectFrom = (snap: Snapshot, events: KernelEvent[], now: number, cfg?: LearnedConfig) => projectWith(snap, events, now, cfg).ships;

/** A projector that remembers its last snapshot, for the kernel's main projection. */
export function makeProjector() {
  let snap: Snapshot | null = null;
  return (events: KernelEvent[], now: number, cfg?: LearnedConfig) => {
    const r = projectWith(snap, events, now, cfg);
    snap = r.snap;
    return { ships: r.ships, reused: r.reused };
  };
}
