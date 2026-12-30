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

type Prepared = Map<string, { evs: KernelEvent[]; last: string; hash: number }>;

// Group the log by shipment and fingerprint each shipment’s events in the same pass (#1472): the
// coarse clock re-projects every five minutes over an unchanged log, and grouping plus hashing the
// whole log again was the largest part of that idle tick at 10,000 shipments.
function prepare(events: KernelEvent[]): Prepared {
  const byShip: Prepared = new Map();
  for (const e of events) {
    let a = byShip.get(e.shipmentId);
    if (!a) byShip.set(e.shipmentId, (a = { evs: [], last: e.id, hash: 0x811c9dc5 }));
    a.evs.push(e);
    a.last = e.id;
    a.hash = Math.imul(a.hash ^ (e.recordedAt | 0), 0x01000193);
    a.hash = Math.imul(a.hash ^ (e.id.length * 131 + (e.id.charCodeAt(0) || 0) * 17 + (e.id.charCodeAt(e.id.length - 1) || 0)), 0x01000193);
  }
  for (const a of byShip.values()) a.hash >>>= 0;
  return byShip;
}

function projectPrepared(snap: Snapshot | null, prepared: Prepared, now: number, cfg?: LearnedConfig): { ships: Map<string, ShipmentState>; snap: Snapshot; reused: number } {
  const c = cfg ?? active();
  const prev = snap && snap.cfg === c ? snap.cache : null;
  const out = new Map<string, ShipmentState>();
  const folded: Snapshot['folded'] = new Map();
  const cache: Snapshot['cache'] = new Map();
  let reused = 0;
  for (const [id, { evs, last, hash }] of prepared) {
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

/** Project, reusing delivered shipments from the snapshot whose events have not changed; returns the map and the next snapshot. */
export function projectWith(snap: Snapshot | null, events: KernelEvent[], now: number, cfg?: LearnedConfig): { ships: Map<string, ShipmentState>; snap: Snapshot; reused: number } {
  return projectPrepared(snap, prepare(events), now, cfg);
}
export const snapshot = (events: KernelEvent[], now: number, cfg?: LearnedConfig) => projectWith(null, events, now, cfg).snap;
export const projectFrom = (snap: Snapshot, events: KernelEvent[], now: number, cfg?: LearnedConfig) => projectWith(snap, events, now, cfg).ships;

/** A projector that remembers its last snapshot, for the kernel's main projection. */
export function makeProjector() {
  let snap: Snapshot | null = null;
  // the kernel hands over the same log array until an event lands, so its grouping and fingerprints
  // are kept by identity: a coarse-clock tick over an unchanged log then refolds only the shipments
  // still moving, instead of regrouping every event (#1472). A new array is always regrouped, even
  // one of the same length, so a divergent log can never read the previous grouping.
  let kept: { events: KernelEvent[]; prepared: Prepared } | null = null;
  return (events: KernelEvent[], now: number, cfg?: LearnedConfig) => {
    if (!kept || kept.events !== events) kept = { events, prepared: prepare(events) };
    const r = projectPrepared(snap, kept.prepared, now, cfg);
    snap = r.snap;
    return { ships: r.ships, reused: r.reused };
  };
}
