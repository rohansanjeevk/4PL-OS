import type {
  KernelEvent,
  LegState,
  MilestoneState,
  ShipmentState,
  ShipmentStatus,
  StoredDoc,
} from './types';
import type { RawDoc } from './store';
import { active, type LearnedConfig } from './config';
import { eventKey } from './work';

// Flatten stored docs (single events or batches) into a de-duplicated, ordered event list. An event is the
// same fact only within its workspace (`eventKey`), so a sandbox copy never hides a live one (#303).
export function flatten(docs: RawDoc[]): KernelEvent[] {
  const seen = new Map<string, KernelEvent>();
  for (const d of docs) {
    const doc = d.data as unknown as StoredDoc;
    if (!doc || typeof doc !== 'object') continue;
    if (doc.kind === 'event' && doc.event?.id) seen.set(eventKey(doc.event), doc.event);
    else if (doc.kind === 'batch' && Array.isArray(doc.events))
      for (const e of doc.events) if (e?.id) seen.set(eventKey(e), e);
  }
  return orderEvents([...seen.values()]);
}

// Order by recordedAt, ties by id (#1472). At 10,000 shipments this runs on
// every docs change over ~105,000 events of many shapes, and a comparator
// sort over those objects was the largest shared cost behind My work's first
// open and idle long tasks. Non-negative finite times order exactly by their
// float64 bits, so four radix passes do it without comparisons; a time
// outside that (never written by the app) keeps the plain sort.
function orderEvents(evs: KernelEvent[]): KernelEvent[] {
  const n = evs.length;
  const buf = new ArrayBuffer(8);
  const f = new Float64Array(buf);
  const u = new Uint32Array(buf);
  let lo = new Uint32Array(n);
  let hi = new Uint32Array(n);
  let idx = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const t = evs[i].recordedAt;
    if (!(t >= 0) || !Number.isFinite(t)) return evs.sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1));
    f[0] = t;
    lo[i] = u[0];
    hi[i] = u[1];
    idx[i] = i;
  }
  let lo2 = new Uint32Array(n);
  let hi2 = new Uint32Array(n);
  let idx2 = new Uint32Array(n);
  const count = new Uint32Array(65536);
  const pass = (key: Uint32Array, shift: number) => {
    count.fill(0);
    for (let i = 0; i < n; i++) count[(key[i] >>> shift) & 0xffff]++;
    let sum = 0;
    for (let i = 0; i < 65536; i++) {
      const c = count[i];
      count[i] = sum;
      sum += c;
    }
    for (let i = 0; i < n; i++) {
      const p = count[(key[i] >>> shift) & 0xffff]++;
      lo2[p] = lo[i];
      hi2[p] = hi[i];
      idx2[p] = idx[i];
    }
    [lo, lo2] = [lo2, lo];
    [hi, hi2] = [hi2, hi];
    [idx, idx2] = [idx2, idx];
  };
  pass(lo, 0);
  pass(lo, 16);
  pass(hi, 0);
  pass(hi, 16);
  const out: KernelEvent[] = new Array(n);
  for (let i = 0; i < n; i++) out[i] = evs[idx[i]];
  // same-millisecond ties order by id, as the comparator did; equal ids (a
  // live and a sandbox copy) keep their log order, the sort being stable
  for (let i = 0; i < n; ) {
    let j = i + 1;
    while (j < n && out[j].recordedAt === out[i].recordedAt) j++;
    if (j - i > 1) {
      const run = out.slice(i, j).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      for (let k = i; k < j; k++) out[k] = run[k - i];
    }
    i = j;
  }
  return out;
}

// Fold events into shipment states as known at `asOf`, evaluated at time `now`.
export function project(events: KernelEvent[], now: number, asOf = Infinity, cfg?: LearnedConfig): Map<string, ShipmentState> {
  const c = cfg ?? active();
  const out = new Map<string, ShipmentState>();
  const byShip = new Map<string, KernelEvent[]>();
  for (const e of events) {
    if (e.recordedAt > asOf) continue;
    let arr = byShip.get(e.shipmentId);
    if (!arr) byShip.set(e.shipmentId, (arr = []));
    arr.push(e);
  }
  const t = Math.min(now, asOf);
  for (const [id, evs] of byShip) {
    const s = foldShipment(id, evs, t, c);
    if (s) out.set(id, s);
  }
  return out;
}

export function foldShipment(id: string, evs: KernelEvent[], now: number, cfg: LearnedConfig): ShipmentState | null {
  const created = evs.find((e) => e.type === 'SHIPMENT_CREATED');
  if (!created || created.type !== 'SHIPMENT_CREATED') return null;
  const plan = created.plan;
  // a shipment has a handful of legs and milestones, and at 10,000 shipments this fold runs
  // tens of thousands of times behind Prediction quality alone (arrival replays, calibration,
  // scoring), so legs and milestones are found by walking those handfuls and the est in force
  // is kept in a list beside the milestones — building three maps per fold was the fold's
  // allocation cost (#1472)
  const legs: LegState[] = [];
  const all: MilestoneState[] = [];
  const estAt: number[] = []; // recordedAt of the est in force, beside `all`; -1 while none is
  const legStart: number[] = []; // where each leg's milestones start in `all`
  const modes: ShipmentState['modes'] = [];
  for (const l of plan.legs) {
    const milestones = l.milestones.map((m) => ({ ...m }));
    legStart.push(all.length);
    for (const m of milestones) {
      all.push(m);
      estAt.push(-1);
    }
    legs.push({ ...l, milestones, status: 'planned' });
    if (!modes.includes(l.mode)) modes.push(l.mode);
  }
  // walked from the end, so a repeated seq or code keeps the last one, as the maps did
  const legAt = (seq: number) => {
    for (let i = legs.length - 1; i >= 0; i--) if (legs[i].seq === seq) return i;
    return -1;
  };
  const msAt = (li: number, code: string) => {
    const ms = legs[li].milestones;
    for (let i = ms.length - 1; i >= 0; i--) if (ms[i].code === code) return legStart[li] + i;
    return -1;
  };
  const disruptions: ShipmentState['disruptions'] = [];
  const mitigations: NonNullable<ShipmentState['mitigations']> = [];
  let podUploaded = false;
  let refs = plan.refs; // references can be added or corrected after creation
  let lastEventAt = created.occurredAt;

  for (const e of evs) {
    if (e.type === 'SHIPMENT_WITHDRAWN') {
      // brought in by mistake and taken out again (#1204): it leaves every screen; its events stay in the log
      return null;
    } else if (e.type === 'MILESTONE') {
      const li = legAt(e.legSeq);
      const mi = li < 0 ? -1 : msAt(li, e.code);
      if (mi < 0) continue;
      const m = all[mi];
      if (e.classifier === 'ACT') {
        if (!m.actRecordedAt || e.recordedAt >= m.actRecordedAt) {
          m.act = e.at;
          m.actRecordedAt = e.recordedAt;
          if (e.pod) m.pod = true;
        }
      } else if (estAt[mi] <= e.recordedAt) {
        m.est = e.at;
        estAt[mi] = e.recordedAt;
      }
      lastEventAt = Math.max(lastEventAt, e.recordedAt);
    } else if (e.type === 'POD_UPLOADED') {
      podUploaded = true;
      const li = legAt(e.legSeq);
      const mi = li < 0 ? -1 : msAt(li, 'DELIVERED');
      if (mi >= 0) all[mi].pod = true;
    } else if (e.type === 'DISRUPTION') {
      disruptions.push(e);
    } else if (e.type === 'SHIPMENT_REF_SET') {
      refs = { ...refs };
      if (e.value.trim()) refs[e.key] = e.value.trim();
      else delete refs[e.key];
    } else if (e.type === 'EWAY_BILL_SET') {
      // the newest record is the bill; the plan keeps the one the shipment came with (#1220)
      const li = legAt(e.legSeq);
      const leg = li < 0 ? undefined : legs[li];
      if (!leg || (leg.ewaySetAt ?? -1) > e.recordedAt) continue;
      const had = leg.details.ewayBill;
      if (refs['E-way bill'] == null || refs['E-way bill'] === String(had ?? '')) refs = { ...refs, 'E-way bill': e.number };
      leg.details = { ...leg.details, ewayBill: e.number, ewayExpiresAt: e.validUntil };
      leg.ewaySetAt = e.recordedAt;
    } else if (e.type === 'MITIGATION') {
      mitigations.push({ kind: e.kind, legSeq: e.legSeq, at: e.occurredAt, id: e.id });
    }
  }

  for (const l of legs) {
    let done = 0;
    for (const m of l.milestones) if (m.act != null) done++;
    l.status = done === l.milestones.length ? 'done' : done > 0 ? 'active' : 'planned';
  }
  // A leg after an active/done one with nothing yet stays planned; a leg whose later milestone
  // is reported but an earlier one missing still counts as active (data gaps happen).
  const cur = legs.find((l) => l.status !== 'done') ?? legs[legs.length - 1];

  const last = all[all.length - 1];
  const plannedEta = last.plannedAt;

  // ETA v1: carry the most recent observed or estimated delay forward.
  let carried = 0;
  let lastActIdx = -1;
  for (let i = 0; i < all.length; i++) if (all[i].act != null) lastActIdx = i;
  if (lastActIdx >= 0) {
    const m = all[lastActIdx];
    const d = m.act! - m.plannedAt;
    carried = d > 0 ? d : d * 0.5;
  }
  for (let i = all.length - 1; i > lastActIdx; i--) {
    if (all[i].est != null) {
      carried = all[i].est! - all[i].plannedAt;
      break;
    }
  }
  const next = all[lastActIdx + 1];
  if (next && now > next.plannedAt + carried) carried = Math.max(carried, now - next.plannedAt);

  // learned lane prior: the typical delay this lane ends up with, scaled by how much of the trip is left
  const priorH = cfg.eta.laneDelayH[plan.sim?.profile ?? 'Manual'] ?? 0;
  if (priorH > 0 && last.act == null) {
    let open = 0;
    for (const m of all) if (m.act == null) open++;
    const remaining = open / all.length;
    carried = Math.max(carried, priorH * 3600_000 * remaining);
  }
  const delivered = last.act;
  const predictedEta = delivered ?? plannedEta + carried;

  return {
    id,
    plan: refs === plan.refs ? plan : { ...plan, refs },
    createdAt: created.occurredAt,
    legs,
    status: statusOf(legs, cur, !!delivered, now),
    currentLeg: cur.seq,
    plannedEta,
    predictedEta,
    actualDelivery: delivered,
    driftH: (predictedEta - plannedEta) / 3600_000,
    lastEventAt,
    modes,
    events: evs,
    disruptions,
    mitigations,
    podUploaded: podUploaded || !!last.pod,
  };
}

function statusOf(legs: LegState[], cur: LegState, delivered: boolean, now: number): ShipmentStatus {
  if (delivered) return 'Delivered';
  let anyAct = false;
  for (const l of legs) {
    for (const m of l.milestones)
      if (m.act != null) {
        anyAct = true;
        break;
      }
    if (anyAct) break;
  }
  if (!anyAct) return legs[0].milestones[0].plannedAt > now ? 'Planned' : 'At origin';
  // the current leg's acted steps, read once (#1472)
  let discharged = false,
    arrived = false,
    customs = false,
    customsStep = false,
    departed = false,
    pickedUp = false;
  for (const m of cur.milestones) {
    if (m.code === 'CUSTOMS_CLEARED') customsStep = true;
    if (m.act == null) continue;
    if (m.code === 'DISCHARGED') discharged = true;
    else if (m.code === 'ARRIVED') arrived = true;
    else if (m.code === 'CUSTOMS_CLEARED') customs = true;
    else if (m.code === 'DEPARTED') departed = true;
    else if (m.code === 'PICKED_UP') pickedUp = true;
  }
  const isLast = cur.seq === legs[legs.length - 1].seq;
  switch (cur.mode) {
    case 'ocean':
    case 'air':
      if (discharged || arrived) return customs ? 'At port' : customsStep ? 'In customs' : 'At port';
      if (departed) return 'In transit';
      return cur.status === 'planned' ? 'In transit' : 'At port';
    case 'road':
      if (departed || pickedUp) return isLast ? 'Out for delivery' : 'In transit';
      return 'In transit';
    case 'warehouse':
      return 'In warehouse';
  }
}

// Predicted time for a milestone not yet reached, given the shipment's carried delay.
export function predictedAt(s: ShipmentState, m: MilestoneState): number {
  if (m.act != null) return m.act;
  if (m.est != null) return m.est;
  return m.plannedAt + (s.predictedEta - s.plannedEta);
}
