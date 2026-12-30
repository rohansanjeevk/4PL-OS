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
const fingerprint = (hash: number, e: KernelEvent) => {
  hash = Math.imul(hash ^ (e.recordedAt | 0), 0x01000193);
  return Math.imul(hash ^ (e.id.length * 131 + (e.id.charCodeAt(0) || 0) * 17 + (e.id.charCodeAt(e.id.length - 1) || 0)), 0x01000193);
};

function prepare(events: KernelEvent[]): Prepared {
  const byShip: Prepared = new Map();
  for (const e of events) {
    let a = byShip.get(e.shipmentId);
    if (!a) byShip.set(e.shipmentId, (a = { evs: [], last: e.id, hash: 0x811c9dc5 }));
    a.evs.push(e);
    a.last = e.id;
    a.hash = fingerprint(a.hash, e);
  }
  for (const a of byShip.values()) a.hash >>>= 0;
  return byShip;
}

// Extend a grouping with the events appended after it (#1472): at 10,000 shipments an append
// regrouped and re-fingerprinted all ~105,000 events (~33 ms of the ~45 ms append tick offline),
// although only the appended events are new. A touched shipment’s entry is copied before its
// events grow, so a state folded earlier keeps the very `events` list it was folded from; a new
// shipment joins at the end, where a full grouping would first meet it, so order is unchanged.
// The fingerprint continues from the stored value: the mixing is 32-bit throughout, so the
// result is the one a full grouping of the longer log gives.
function extend(prepared: Prepared, events: KernelEvent[], from: number) {
  const touched = new Set<string>();
  for (let i = from; i < events.length; i++) {
    const e = events[i];
    let a = prepared.get(e.shipmentId);
    if (!a) prepared.set(e.shipmentId, (a = { evs: [], last: e.id, hash: 0x811c9dc5 }));
    else if (!touched.has(e.shipmentId)) prepared.set(e.shipmentId, (a = { evs: [...a.evs], last: a.last, hash: a.hash }));
    touched.add(e.shipmentId);
    a.evs.push(e);
    a.last = e.id;
    a.hash = fingerprint(a.hash, e);
  }
  for (const id of touched) prepared.get(id)!.hash >>>= 0;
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

// The grouping a snapshot was projected from, kept beside it rather than on it (#1472):
// snapshot reuse regrouped and re-fingerprinted the whole log on every call (~45 ms at
// 10,000 shipments offline), although an append only adds a tail. When every event the
// grouping was built from stands identical at the head of the new array, only the tail is
// grouped, continuing each touched shipment’s fingerprint from its stored value (32-bit
// mixing throughout, so the result is the full grouping’s); a touched shipment’s entry is
// copied before its events grow, so a state folded earlier keeps the `events` list it was
// folded from, and a new shipment joins at the end, where a full grouping would first meet
// it. Anything else — a shorter log, a same-length replacement, an event written into the
// middle, a snapshot this module did not project — is grouped in full, so a divergent log
// can never read the previous grouping. The tail is grouped by the same `extend` the
// incremental projector below uses (#1715).
const groupings = new WeakMap<Snapshot, { events: KernelEvent[]; prepared: Prepared }>();


/** Project, reusing delivered shipments from the snapshot whose events have not changed; returns the map and the next snapshot. */
export function projectWith(snap: Snapshot | null, events: KernelEvent[], now: number, cfg?: LearnedConfig): { ships: Map<string, ShipmentState>; snap: Snapshot; reused: number } {
  const kept = snap ? groupings.get(snap) : undefined;
  let prepared: Prepared | null = null;
  if (kept) {
    if (kept.events === events) prepared = kept.prepared;
    else {
      const prev = kept.events;
      let appended = events.length >= prev.length;
      for (let i = 0; appended && i < prev.length; i++) if (events[i] !== prev[i]) appended = false;
      if (appended) {
        if (events.length > prev.length) extend(kept.prepared, events, prev.length);
        // the record advances with the grouping it describes: an older snapshot sharing
        // this record must not read the extended grouping as its own shorter log’s
        kept.events = events;
        prepared = kept.prepared;
      }
    }
  }
  if (!prepared) prepared = prepare(events);
  const r = projectPrepared(snap, prepared, now, cfg);
  // snapshots projected from one grouping share its record, so the record’s advance
  // above is seen by every older snapshot that grouping was extended under
  groupings.set(r.snap, kept && prepared === kept.prepared ? kept : { events, prepared });
  return r;
}
export const snapshot = (events: KernelEvent[], now: number, cfg?: LearnedConfig) => projectWith(null, events, now, cfg).snap;
export const projectFrom = (snap: Snapshot, events: KernelEvent[], now: number, cfg?: LearnedConfig) => projectWith(snap, events, now, cfg).ships;

/** A projector that remembers its last snapshot, for the kernel's main projection. */
export function makeProjector() {
  let snap: Snapshot | null = null;
  // the kernel hands over the same log array until an event lands, so its grouping and fingerprints
  // are kept by identity: a coarse-clock tick over an unchanged log then refolds only the shipments
  // still moving, instead of regrouping every event (#1472). An append lands as a new array holding
  // the very same event objects with the new ones after them, so when every kept event stands
  // identical at the head of the new array only the appended tail is grouped and fingerprinted.
  // Anything else — a shorter log, a same-length replacement, an event written into the middle —
  // fails that check and is regrouped in full, so a divergent log can never read the previous
  // grouping (#1472).
  let kept: { events: KernelEvent[]; prepared: Prepared } | null = null;
  return (events: KernelEvent[], now: number, cfg?: LearnedConfig) => {
    if (!kept) kept = { events, prepared: prepare(events) };
    else if (kept.events !== events) {
      const prev = kept.events;
      let appended = events.length >= prev.length;
      for (let i = 0; appended && i < prev.length; i++) if (events[i] !== prev[i]) appended = false;
      if (appended) {
        if (events.length > prev.length) extend(kept.prepared, events, prev.length);
        kept = { events, prepared: kept.prepared };
      } else kept = { events, prepared: prepare(events) };
    }
    const r = projectPrepared(snap, kept.prepared, now, cfg);
    snap = r.snap;
    return { ships: r.ships, reused: r.reused };
  };
}
