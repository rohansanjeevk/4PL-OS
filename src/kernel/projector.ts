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
// open and idle long tasks. The whole-millisecond part of each time, from
// the earliest, orders exactly in 12-bit radix passes over the integer key
// — three passes for a span under 2^36 ms (about 2.2 years), more only for
// a wider span, and only the index array moves; events inside one whole
// millisecond (simulated times carry a fraction) then order by their exact
// time and id. A time that is not finite (never written by the app) keeps
// the plain sort.
function orderEvents(evs: KernelEvent[]): KernelEvent[] {
  const n = evs.length;
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < n; i++) {
    const t = evs[i].recordedAt;
    if (!Number.isFinite(t)) return evs.sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1));
    if (t < min) min = t;
    if (t > max) max = t;
  }
  const minMs = Math.floor(min);
  const span = Math.floor(max) - minMs;
  if (!(span < 9007199254740992)) return evs.sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1));
  const lo = new Uint32Array(n);
  const hi = new Uint32Array(n);
  let idx = new Uint32Array(n);
  let idx2 = new Uint32Array(n);
  const dig = new Uint16Array(n);
  for (let i = 0; i < n; i++) {
    const k = Math.floor(evs[i].recordedAt) - minMs;
    lo[i] = k >>> 0;
    hi[i] = Math.floor(k / 4294967296);
    idx[i] = i;
  }
  const count = new Uint32Array(4096);
  const passes = span < 4096 ? 1 : span < 16777216 ? 2 : span < 68719476736 ? 3 : span < 281474976710656 ? 4 : 5;
  for (let pass = 0; pass < passes; pass++) {
    count.fill(0);
    if (pass === 0) for (let i = 0; i < n; i++) { const d = lo[idx[i]] & 4095; dig[i] = d; count[d]++; }
    else if (pass === 1) for (let i = 0; i < n; i++) { const d = (lo[idx[i]] >>> 12) & 4095; dig[i] = d; count[d]++; }
    else if (pass === 2) for (let i = 0; i < n; i++) { const d = ((lo[idx[i]] >>> 24) | (hi[idx[i]] << 8)) & 4095; dig[i] = d; count[d]++; }
    else if (pass === 3) for (let i = 0; i < n; i++) { const d = (hi[idx[i]] >>> 4) & 4095; dig[i] = d; count[d]++; }
    else for (let i = 0; i < n; i++) { const d = hi[idx[i]] >>> 16; dig[i] = d; count[d]++; }
    let sum = 0;
    for (let i = 0; i < 4096; i++) {
      const c = count[i];
      count[i] = sum;
      sum += c;
    }
    for (let i = 0; i < n; i++) idx2[count[dig[i]]++] = idx[i];
    const swap = idx;
    idx = idx2;
    idx2 = swap;
  }
  const out: KernelEvent[] = new Array(n);
  for (let i = 0; i < n; i++) out[i] = evs[idx[i]];
  // events inside one whole millisecond order by exact time, then id, as
  // the comparator did; equal times and ids (a live and a sandbox copy)
  // keep their log order, the sort being stable. The run is read off the
  // integer keys the radix left in idx order.
  for (let i = 0; i < n; ) {
    let j = i + 1;
    while (j < n && lo[idx[j]] === lo[idx[i]] && hi[idx[j]] === hi[idx[i]]) j++;
    if (j - i > 1) {
      const run = out.slice(i, j).sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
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
  if (asOf === Infinity) {
    for (const e of events) {
      let arr = byShip.get(e.shipmentId);
      if (!arr) byShip.set(e.shipmentId, (arr = []));
      arr.push(e);
    }
  } else {
    for (const e of events) {
      if (e.recordedAt > asOf) continue;
      let arr = byShip.get(e.shipmentId);
      if (!arr) byShip.set(e.shipmentId, (arr = []));
      arr.push(e);
    }
  }
  const t = Math.min(now, asOf);
  for (const [id, evs] of byShip) {
    const s = foldShipment(id, evs, t, c);
    if (s) out.set(id, s);
  }
  return out;
}

/**
 * `project` for a log that only grows at its end (#1543): what a practice run keeps. A delivered shipment's state does not
 * read the time (its predicted arrival is its delivery and its status "Delivered"), so one whose events are the very ones
 * folded last time, under the same learned settings, is kept as it was, and only the others are folded again. The map's
 * order is `project`'s. `prev` is what this returned last time, for an earlier part of the same log.
 */
export function projectGrowing(prev: { ships: Map<string, ShipmentState>; cfg: LearnedConfig } | null, events: KernelEvent[], now: number, cfg?: LearnedConfig): { ships: Map<string, ShipmentState>; cfg: LearnedConfig } {
  const c = cfg ?? active();
  const keep = prev && prev.cfg === c ? prev.ships : null;
  const out = new Map<string, ShipmentState>();
  const byShip = new Map<string, KernelEvent[]>();
  for (const e of events) {
    let arr = byShip.get(e.shipmentId);
    if (!arr) byShip.set(e.shipmentId, (arr = []));
    arr.push(e);
  }
  for (const [id, evs] of byShip) {
    const was = keep?.get(id);
    const n = evs.length;
    if (was && was.actualDelivery != null && was.events.length === n && was.events[0] === evs[0] && was.events[n - 1] === evs[n - 1]) {
      out.set(id, was);
      continue;
    }
    const s = foldShipment(id, evs, now, c);
    if (s) out.set(id, s);
  }
  return { ships: out, cfg: c };
}

// The predicted delivery as it stood at `asOf`, without folding a whole shipment state
// (#1472): Prediction quality replays every delivered shipment twice (3 days and 1 day
// before delivery) and reads only `predictedEta` and whether it had already delivered, yet
// `project` built the legs, milestones, disruptions and status each time. This walks the
// same events and keeps only each milestone's act/est in force, in the same order and with
// the same recorded-at guards as the fold, so the two figures are the fold's. The plan's
// layout (planned times, leg starts, any act/est a plan milestone already carries) is kept
// beside the plan object, which is the creation record and is never edited — the fold copies
// its milestones before touching them. A log holding another shipment's events, or a plan
// with no milestones, goes through `project` itself, as the caller did before.
interface PlanLayout {
  legs: unknown;
  total: number;
  planned: Float64Array;
  legSeqs: number[];
  legStarts: Int32Array;
  legLens: Int32Array;
  codes: string[];
  initAct: Float64Array;
  initEst: Float64Array;
  initActRec: Float64Array;
  initActSet: Float64Array;
  initEstSet: Float64Array;
  template: Float64Array;
  lastActRaw: number | undefined;
  profile: string;
}
const planLayouts = new WeakMap<object, PlanLayout>();
function layoutOf(plan: Extract<KernelEvent, { type: 'SHIPMENT_CREATED' }>['plan']): PlanLayout {
  const held = planLayouts.get(plan);
  if (held && held.legs === plan.legs) return held;
  let total = 0;
  for (const l of plan.legs) total += l.milestones.length;
  const layout: PlanLayout = {
    legs: plan.legs,
    total,
    planned: new Float64Array(total),
    legSeqs: plan.legs.map((l) => l.seq),
    legStarts: new Int32Array(plan.legs.length),
    legLens: new Int32Array(plan.legs.length),
    codes: new Array(total),
    initAct: new Float64Array(total).fill(NaN),
    initEst: new Float64Array(total).fill(NaN),
    initActRec: new Float64Array(total).fill(NaN),
    initActSet: new Float64Array(total),
    initEstSet: new Float64Array(total),
    template: new Float64Array(0),
    lastActRaw: undefined,
    profile: plan.sim?.profile ?? 'Manual',
  };
  let p = 0;
  plan.legs.forEach((l, li) => {
    layout.legStarts[li] = p;
    layout.legLens[li] = l.milestones.length;
    for (const m of l.milestones) {
      const preset = m as MilestoneState;
      layout.planned[p] = m.plannedAt;
      layout.codes[p] = m.code;
      if (preset.act != null) { layout.initAct[p] = preset.act; layout.initActSet[p] = 1; }
      if (preset.est != null) { layout.initEst[p] = preset.est; layout.initEstSet[p] = 1; }
      if (preset.actRecordedAt != null) layout.initActRec[p] = preset.actRecordedAt;
      if (p === total - 1) layout.lastActRaw = preset.act;
      p++;
    }
  });
  // the six state runs as one template, copied per replay
  layout.template = new Float64Array(total * 6);
  layout.template.set(layout.initAct, 0);
  layout.template.set(layout.initEst, total);
  layout.template.set(layout.initActRec, 2 * total);
  layout.template.fill(-1, 3 * total, 4 * total);
  layout.template.set(layout.initActSet, 4 * total);
  layout.template.set(layout.initEstSet, 5 * total);
  planLayouts.set(plan, layout);
  return layout;
}

export function predictedEtaAsOf(events: KernelEvent[], now: number, asOf = Infinity, cfg?: LearnedConfig): { predictedEta: number; actualDelivery: number | undefined } | undefined {
  const c = cfg ?? active();
  let created: Extract<KernelEvent, { type: 'SHIPMENT_CREATED' }> | undefined;
  for (const e of events) {
    if (e.recordedAt > asOf) continue;
    if (e.type === 'SHIPMENT_CREATED') { created = e; break; }
  }
  if (!created) return undefined;
  const layout = layoutOf(created.plan);
  const total = layout.total;
  const whole = () => {
    const first = [...project(events, now, asOf, c).values()][0];
    return first ? { predictedEta: first.predictedEta, actualDelivery: first.actualDelivery } : undefined;
  };
  if (!total) return whole();
  // act, est, actRecordedAt, estRecordedAt, act set, est set — one array, six runs
  const st = layout.template.slice();
  let lastActRaw = layout.lastActRaw;
  let withdrawn = false;
  for (const e of events) {
    if (e.recordedAt > asOf) continue;
    if (e.shipmentId !== created.shipmentId) return whole();
    if (withdrawn) continue;
    if (e.type === 'SHIPMENT_WITHDRAWN') { withdrawn = true; continue; }
    if (e.type !== 'MILESTONE') continue;
    // the fold's walk: legs from the end, the first with this seq, its last milestone of
    // this code — a repeated seq whose last leg lacks the code matches nothing
    let mi = -1;
    for (let li = layout.legSeqs.length - 1; li >= 0; li--) {
      if (layout.legSeqs[li] !== e.legSeq) continue;
      const start = layout.legStarts[li];
      for (let i = layout.legLens[li] - 1; i >= 0; i--)
        if (layout.codes[start + i] === e.code) { mi = start + i; break; }
      break;
    }
    if (mi < 0) continue;
    if (e.classifier === 'ACT') {
      const rec = st[2 * total + mi];
      if (Number.isNaN(rec) || rec === 0 || e.recordedAt >= rec) {
        st[mi] = e.at;
        st[2 * total + mi] = e.recordedAt;
        st[4 * total + mi] = e.at != null ? 1 : 0;
        if (mi === total - 1) lastActRaw = e.at;
      }
    } else if (st[3 * total + mi] <= e.recordedAt) {
      st[total + mi] = e.at;
      st[3 * total + mi] = e.recordedAt;
      st[5 * total + mi] = e.at != null ? 1 : 0;
    }
  }
  if (withdrawn) return undefined;
  let lastActIdx = -1;
  let open = 0;
  for (let i = 0; i < total; i++) if (st[4 * total + i]) lastActIdx = i; else open++;
  let carried = 0;
  if (lastActIdx >= 0) {
    const d = st[lastActIdx] - layout.planned[lastActIdx];
    carried = d > 0 ? d : d * 0.5;
  }
  for (let i = total - 1; i > lastActIdx; i--)
    if (st[5 * total + i]) { carried = st[total + i] - layout.planned[i]; break; }
  const t = Math.min(now, asOf);
  if (lastActIdx + 1 < total && t > layout.planned[lastActIdx + 1] + carried) carried = Math.max(carried, t - layout.planned[lastActIdx + 1]);
  const priorH = c.eta.laneDelayH[layout.profile] ?? 0;
  if (priorH > 0 && !st[4 * total + total - 1]) carried = Math.max(carried, priorH * 3600_000 * (open / total));
  return { predictedEta: lastActRaw ?? layout.planned[total - 1] + carried, actualDelivery: lastActRaw };
}

export function foldShipment(id: string, evs: KernelEvent[], now: number, cfg: LearnedConfig): ShipmentState | null {
  let created: Extract<KernelEvent, { type: 'SHIPMENT_CREATED' }> | undefined;
  for (const e of evs) {
    if (e.type === 'SHIPMENT_CREATED') {
      created = e;
      break;
    }
  }
  if (!created) return null;
  const plan = created.plan;
  // a shipment has a handful of legs and milestones, and at 10,000 shipments this fold runs
  // tens of thousands of times behind Prediction quality alone (arrival replays, calibration,
  // scoring), so legs and milestones are found by walking those handfuls and the est in force
  // is kept in a list beside the milestones — building three maps per fold was the fold's
  // allocation cost (#1472). The lists are sized once from the plan, and the walks are
  // written out where they are used rather than closed over, so a fold allocates neither
  // the lookup closures nor a leg-start list: a leg's milestones start where the legs
  // before it end.
  const legs: LegState[] = new Array(plan.legs.length);
  let totalMs = 0;
  for (const l of plan.legs) totalMs += l.milestones.length;
  const all: MilestoneState[] = new Array(totalMs);
  const estAt = new Float64Array(totalMs).fill(-1); // recordedAt of the est in force, beside `all`
  const modes: ShipmentState['modes'] = [];
  let msPos = 0;
  for (let li = 0; li < plan.legs.length; li++) {
    const l = plan.legs[li];
    const milestones: MilestoneState[] = new Array(l.milestones.length);
    for (let i = 0; i < l.milestones.length; i++) {
      const m = { ...l.milestones[i] };
      milestones[i] = m;
      all[msPos++] = m;
    }
    legs[li] = { ...l, milestones, status: 'planned' };
    if (!modes.includes(l.mode)) modes.push(l.mode);
  }
  // walked from the end, so a repeated seq or code keeps the last one, as the maps did;
  // returns the milestone's place in `all`, or -1
  const msIndex = (seq: number, code: string) => {
    let start = totalMs;
    for (let li = legs.length - 1; li >= 0; li--) {
      start -= legs[li].milestones.length;
      if (legs[li].seq !== seq) continue;
      const ms = legs[li].milestones;
      for (let i = ms.length - 1; i >= 0; i--) if (ms[i].code === code) return start + i;
      return -1;
    }
    return -1;
  };
  const disruptions: ShipmentState['disruptions'] = [];
  const mitigations: NonNullable<ShipmentState['mitigations']> = [];
  let podUploaded = false;
  let refs = plan.refs; // references can be added or corrected after creation
  let lastEventAt = created.occurredAt;

  for (const e of evs) {
    if (e.type === 'MILESTONE') {
      // most of a log is milestones, so this branch is first and its walk is written out
      let mi = -1;
      let start = totalMs;
      for (let li = legs.length - 1; li >= 0; li--) {
        start -= legs[li].milestones.length;
        if (legs[li].seq !== e.legSeq) continue;
        const ms = legs[li].milestones;
        for (let i = ms.length - 1; i >= 0; i--)
          if (ms[i].code === e.code) {
            mi = start + i;
            break;
          }
        break;
      }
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
      if (e.recordedAt > lastEventAt) lastEventAt = e.recordedAt;
    } else if (e.type === 'SHIPMENT_WITHDRAWN') {
      // brought in by mistake and taken out again (#1204): it leaves every screen; its events stay in the log
      return null;
    } else if (e.type === 'POD_UPLOADED') {
      podUploaded = true;
      const mi = msIndex(e.legSeq, 'DELIVERED');
      if (mi >= 0) all[mi].pod = true;
    } else if (e.type === 'DISRUPTION') {
      disruptions.push(e);
    } else if (e.type === 'SHIPMENT_REF_SET') {
      refs = { ...refs };
      if (e.value.trim()) refs[e.key] = e.value.trim();
      else delete refs[e.key];
    } else if (e.type === 'EWAY_BILL_SET') {
      // the newest record is the bill; the plan keeps the one the shipment came with (#1220)
      let leg: LegState | undefined;
      for (let li = legs.length - 1; li >= 0; li--)
        if (legs[li].seq === e.legSeq) {
          leg = legs[li];
          break;
        }
      if (!leg || (leg.ewaySetAt ?? -1) > e.recordedAt) continue;
      const had = leg.details.ewayBill;
      if (refs['E-way bill'] == null || refs['E-way bill'] === String(had ?? '')) refs = { ...refs, 'E-way bill': e.number };
      leg.details = { ...leg.details, ewayBill: e.number, ewayExpiresAt: e.validUntil };
      leg.ewaySetAt = e.recordedAt;
    } else if (e.type === 'MITIGATION') {
      mitigations.push({ kind: e.kind, legSeq: e.legSeq, at: e.occurredAt, id: e.id });
    }
  }

  // one walk over the milestones settles each leg's status, the last acted
  // milestone and how many are still open, which the ETA and status below
  // each used to scan for separately (#1472)
  let lastActIdx = -1;
  let open = 0;
  let pos = 0;
  for (const l of legs) {
    let done = 0;
    for (const m of l.milestones) {
      if (m.act != null) {
        done++;
        lastActIdx = pos;
      } else open++;
      pos++;
    }
    l.status = done === l.milestones.length ? 'done' : done > 0 ? 'active' : 'planned';
  }
  // A leg after an active/done one with nothing yet stays planned; a leg whose later milestone
  // is reported but an earlier one missing still counts as active (data gaps happen).
  let cur = legs[legs.length - 1];
  for (const l of legs)
    if (l.status !== 'done') {
      cur = l;
      break;
    }

  const last = all[all.length - 1];
  const plannedEta = last.plannedAt;

  // ETA v1: carry the most recent observed or estimated delay forward.
  let carried = 0;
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
    status: statusOf(legs, cur, !!delivered, lastActIdx >= 0, now),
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

function statusOf(legs: LegState[], cur: LegState, delivered: boolean, anyAct: boolean, now: number): ShipmentStatus {
  if (delivered) return 'Delivered';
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
