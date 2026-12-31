// Disruption radar. Reads what the whole network is reporting (actual milestones and carriers' revised
// estimates, each counted only from the moment it was reported), finds places and carriers where delay
// has jumped against their own recent normal, groups the evidence into incidents, and works out which
// tracked shipments are heading into each one. Pure and replayable: computeRadar(index, own, t) gives
// the radar exactly as it would have looked at time t.
import type { KernelEvent, MilestoneCode, Mode, Severity, ShipmentState } from './types';
import type { RuleHit } from './rules';
import { CLIENT, LOC, PARTY } from './ref';
import { shipSla } from './sla';
import { sortedNums } from './stats';
import { D, H } from './ids';
import { PROFILES } from './sim';
import type { Shock, World } from './world';

export type IncidentKind = 'port' | 'roll' | 'customs' | 'aircap' | 'road' | 'carrier';
export const KIND_LABEL: Record<IncidentKind, string> = {
  port: 'Port congestion',
  roll: 'Rolled sailings',
  customs: 'Customs slowdown',
  aircap: 'Air capacity crunch',
  road: 'Road corridor slowdown',
  carrier: 'Carrier underperforming peers',
};
// minimum jump over normal (hours per shipment) before a place is worth flagging; recent window; how fast the effect fades for shipments further out
const KIND: Record<Exclude<IncidentKind, 'carrier'>, { thr: number; windowD: number; fadeD: number }> = {
  port: { thr: 16, windowD: 3, fadeD: 9 },
  roll: { thr: 16, windowD: 4, fadeD: 8 },
  customs: { thr: 10, windowD: 3, fadeD: 5 },
  aircap: { thr: 4, windowD: 3, fadeD: 5 },
  road: { thr: 3, windowD: 3, fadeD: 6 },
};

export function kindOf(mode: Mode, code: MilestoneCode, isLegEnd: boolean): Exclude<IncidentKind, 'carrier'> | null {
  if (code === 'CUSTOMS_CLEARED') return 'customs';
  if (mode === 'ocean') return code === 'ARRIVED' || code === 'DISCHARGED' ? 'port' : code === 'DEPARTED' ? 'roll' : null;
  if (mode === 'air') return code === 'DEPARTED' ? 'aircap' : null;
  if (mode === 'road') return isLegEnd ? 'road' : null;
  return null;
}

interface Obs {
  t: number; // when the network learned it
  until: number; // superseded at (an estimate replaced by a newer one or by the actual)
  added: number; // hours of delay added at this step
  est: boolean;
}
/** one shipment's pass through one place and step, whether or not anything has been reported yet */
interface Slot {
  due: number; // when it was due there, given the delay it arrived with
  party: string;
  obs: Obs[];
  readyAt: number; // when the step before it was reported done (so silence after `due` means it is stuck here)
  gapAt: number; // when a later step was reported: from then on, silence here is a data gap, not a delay
}
interface KeyMeta {
  kind: Exclude<IncidentKind, 'carrier'>;
  loc: string;
  code: MilestoneCode;
  mode: Mode;
}

// A shipment’s slots depend only on its events and legs, and the radar re-senses every couple of
// minutes over the same shipment objects while the page sits idle: at 10,000 shipments rebuilding
// every slot was the largest shared idle cost (#1472). Slots are cached per shipment object,
// checked against every event, leg and milestone object they were built from, so a shipment whose
// log grew, or a same-length log of different events, misses and is rebuilt. Copies go into each
// index, so a caller changing a slot cannot change the cache or another index.
interface ShipSlots {
  events: KernelEvent[];
  legs: object[]; // each leg followed by its milestones, in order
  entries: { key: string; meta: KeyMeta; slot: Slot }[];
}
const slotCache = new WeakMap<ShipmentState, ShipSlots>();
const sameSlots = (hit: ShipSlots, s: ShipmentState): boolean => {
  if (hit.events.length !== s.events.length) return false;
  for (let i = 0; i < hit.events.length; i++) if (hit.events[i] !== s.events[i]) return false;
  let n = 0;
  for (const l of s.legs) {
    if (hit.legs[n++] !== l) return false;
    for (const m of l.milestones) if (hit.legs[n++] !== m) return false;
  }
  return n === hit.legs.length;
};

export class ObsIndex {
  byKey = new Map<string, Slot[]>();
  meta = new Map<string, KeyMeta>();
  parties = new Set<string>();
  journeys = 0;
  constructor(ships: Iterable<ShipmentState>) {
    // plain loops and parallel arrays, no per-shipment maps or flatMap objects:
    // at 10,000 shipments the allocation was the cost (#1472)
    // scratch buffers reused across shipments, emptied each time
    const recLeg: number[] = [];
    const recCode: string[] = [];
    const recAct: (number | undefined)[] = [];
    const recEsts: ({ at: number; t: number }[] | undefined)[] = [];
    const flatLeg: ShipmentState['legs'][number][] = [];
    const flatM: ShipmentState['legs'][number]['milestones'][number][] = [];
    const flatMi: number[] = [];
    const flatRec: number[] = [];
    const laterAct: number[] = [];
    const add = (entries: ShipSlots['entries']) => {
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        let arr = this.byKey.get(e.key);
        if (!arr) {
          this.byKey.set(e.key, (arr = []));
          this.meta.set(e.key, e.meta);
        }
        const slot = e.slot;
        this.parties.add(slot.party);
        const obs: Obs[] = new Array(slot.obs.length);
        for (let j = 0; j < obs.length; j++) {
          const o = slot.obs[j];
          obs[j] = { t: o.t, until: o.until, added: o.added, est: o.est };
        }
        arr.push({ due: slot.due, party: slot.party, obs, readyAt: slot.readyAt, gapAt: slot.gapAt });
      }
    };
    for (const s of ships) {
      this.journeys++;
      const hit = slotCache.get(s);
      if (hit && sameSlots(hit, s)) {
        add(hit.entries);
        continue;
      }
      const entries: ShipSlots['entries'] = [];
      let created = 0;
      // milestone reports by leg and code, few per shipment, found by scan
      recLeg.length = recCode.length = recAct.length = recEsts.length = 0;
      for (const e of s.events) {
        if (e.type === 'SHIPMENT_CREATED') created = e.recordedAt;
        if (e.type !== 'MILESTONE') continue;
        let ri = -1;
        for (let i = 0; i < recLeg.length; i++)
          if (recLeg[i] === e.legSeq && recCode[i] === e.code) { ri = i; break; }
        if (ri < 0) {
          ri = recLeg.length;
          recLeg.push(e.legSeq);
          recCode.push(e.code);
          recAct.push(undefined);
          recEsts.push(undefined);
        }
        if (e.classifier === 'ACT') recAct[ri] = e.recordedAt;
        else (recEsts[ri] ??= []).push({ at: e.at, t: e.recordedAt });
      }
      // flatten legs/milestones into parallel arrays (flatRec: index into rec*, or -1)
      flatLeg.length = flatM.length = flatMi.length = flatRec.length = 0;
      for (const l of s.legs)
        for (let mi = 0; mi < l.milestones.length; mi++) {
          const m = l.milestones[mi];
          let ri = -1;
          for (let i = 0; i < recLeg.length; i++)
            if (recLeg[i] === l.seq && recCode[i] === m.code) { ri = i; break; }
          flatLeg.push(l);
          flatM.push(m);
          flatMi.push(mi);
          flatRec.push(ri);
        }
      const n = flatM.length;
      // when a later step was reported, scanning from the end
      laterAct.length = n;
      laterAct.fill(Infinity);
      for (let i = n - 2; i >= 0; i--) laterAct[i] = Math.min(laterAct[i + 1], (flatRec[i + 1] >= 0 ? recAct[flatRec[i + 1]] : undefined) ?? Infinity);
      let prev = 0; // delay (h) at the last step that has actually happened
      for (let i = 0; i < n; i++) {
        const l = flatLeg[i];
        const m = flatM[i];
        const ri = flatRec[i];
        const kd = kindOf(l.mode, m.code, flatMi[i] === l.milestones.length - 1);
        const delay = m.act != null ? (m.act - m.plannedAt) / H : null;
        if (kd) {
          const key = `${kd}|${m.locationId}|${m.code}`;
          const slot: Slot = { due: m.plannedAt + prev * H, party: l.partyId, obs: [], readyAt: i === 0 ? created : (flatRec[i - 1] >= 0 ? recAct[flatRec[i - 1]] : undefined) ?? Infinity, gapAt: laterAct[i] };
          if (ri >= 0) {
            const act = recAct[ri];
            const actT = act ?? Infinity;
            const ests = (recEsts[ri] ?? []).sort((x, y) => x.t - y.t);
            for (let j = 0; j < ests.length; j++) {
              const e = ests[j];
              if (e.t >= actT) continue;
              slot.obs.push({ t: e.t, until: Math.min(actT, ests[j + 1]?.t ?? Infinity), added: (e.at - m.plannedAt) / H - prev, est: true });
            }
            if (delay != null && act != null) slot.obs.push({ t: act, until: Infinity, added: delay - prev, est: false });
          }
          entries.push({ key, meta: { kind: kd, loc: m.locationId, code: m.code, mode: l.mode }, slot });
        }
        if (delay != null) prev = delay;
      }
      const legs: object[] = [];
      for (const l of s.legs) {
        legs.push(l);
        for (const m of l.milestones) legs.push(m);
      }
      slotCache.set(s, { events: s.events.slice(), legs, entries });
      add(entries);
    }
    for (const a of this.byKey.values()) a.sort((x, y) => x.due - y.due);
  }
  /** shipments due at this place/step in (from, to] */
  due(key: string, from: number, to: number): Slot[] {
    const a = this.byKey.get(key);
    if (!a) return [];
    let lo = 0,
      hi = a.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (a[m].due <= from) lo = m + 1;
      else hi = m;
    }
    const out: Slot[] = [];
    for (let i = lo; i < a.length && a[i].due <= to; i++) out.push(a[i]);
    return out;
  }
}

const stat = (xs: number[]) => {
  const n = xs.length;
  if (!n) return { n: 0, mean: 0, sd: 0 };
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, n - 1));
  return { n, mean, sd };
};
const known = (sl: Slot, t: number): Obs | null => {
  let o: Obs | null = null;
  for (const x of sl.obs) if (x.t <= t && x.until > t) o = x;
  return o;
};

export interface Signal {
  key: string;
  kind: IncidentKind;
  loc?: string;
  party?: string;
  code?: MilestoneCode;
  recentH: number;
  baseH: number;
  excessH: number;
  n: number;
  nEst: number; // how many of these are carriers' revised estimates rather than actuals
  nSilent: number; // how many are overdue with nothing reported
  z: number;
  from: number; // the arrival window the evidence is about
  to: number;
}
export interface Affected {
  sid: string;
  ref: string;
  clientId: string;
  premium: boolean;
  legSeq: number;
  dueAt: number; // when it reaches the trouble
  addH: number; // expected extra hours if the incident persists
  advised: boolean; // the carrier has already revised its estimate for this step
  willGoLate: boolean; // on time today, late once this lands
  alreadyLate: boolean;
}
export interface Incident {
  id: string;
  kind: IncidentKind;
  loc?: string;
  party?: string;
  title: string;
  place: string;
  excessH: number;
  normalH: number;
  nowH: number;
  n: number;
  nEst: number;
  nSilent: number;
  z: number;
  windowFrom: number;
  windowTo: number;
  code?: MilestoneCode; // the step where the evidence is strongest
  locs: string[];
  startedAt: number;
  severity: Severity;
  series: { t: number; h: number }[]; // jump over normal, daily, last 30 days
  thresholdH: number;
  affected: Affected[];
  clients: string[];
  unadvised: number;
  newlyLate: number;
}
/** The queues the Radar disruption list can be filtered to (#1928): needs attention
 *  is a critical disruption, one with a shipment the carrier has not advised, or one
 *  that would make a shipment late; none of ours has no affected shipment. These are
 *  the severity, unadvised, newlyLate and affected facts each incident already
 *  states. Filtering changes only what is shown. */
export type IncidentQueue = 'attention' | 'critical' | 'unadvised' | 'late' | 'none' | 'all';
export function filterIncidents<T extends { affected: readonly unknown[]; newlyLate: number; severity: Severity; unadvised: number }>(rows: readonly T[], queue: IncidentQueue): T[] {
  if (queue === 'all') return [...rows];
  if (queue === 'attention') return rows.filter((x) => x.severity === 'critical' || x.unadvised > 0 || x.newlyLate > 0);
  if (queue === 'critical') return rows.filter((x) => x.severity === 'critical');
  if (queue === 'unadvised') return rows.filter((x) => x.unadvised > 0);
  if (queue === 'late') return rows.filter((x) => x.newlyLate > 0);
  return rows.filter((x) => x.affected.length === 0);
}
/** what the network is seeing at one place and step right now, flagged or not */
export interface Level {
  loc: string;
  kind: Exclude<IncidentKind, 'carrier'>;
  code: MilestoneCode;
  nowH: number;
  normalH: number;
  excessH: number;
  n: number;
  flagged: boolean;
}
export interface RadarState {
  at: number;
  levels: Level[];
  incidents: Incident[];
  signals: Signal[];
  scanned: number; // place/step and carrier series examined
  journeys: number;
}

const BASE_FROM = 45 * D,
  BASE_TO = 6 * D;
const CAP: Record<Exclude<IncidentKind, 'carrier'>, number> = { port: 72, roll: 96, customs: 72, aircap: 30, road: 24 };

interface Base {
  n: number;
  mean: number;
  sd: number; // robust spread of what is left after carrier and weekday effects
  bigRate: number; // share of very large delays (rolled sailings are all-or-nothing)
  byParty: Map<string, number>; // each carrier's own normal here
  sunday: number; // how much later Sunday arrivals normally run
}
const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const a = sortedNums(xs);
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};
/** robust spread (median absolute deviation, scaled); the centre is worked out once, not per value (#1612) */
export const robustSd = (res: number[]) => {
  const centre = median(res);
  return Math.max(1.5, 1.4826 * median(res.map((x) => Math.abs(x - centre))));
};
// UTC Sunday by arithmetic (the epoch was a Thursday), not a fresh Date per slot (#1472)
const isSun = (t: number) => ((Math.floor(t / D) + 4) % 7 + 7) % 7 === 0;
const expected = (b: Base, sl: Slot) => (b.byParty.get(sl.party) ?? b.mean) + (isSun(sl.due) ? b.sunday : 0);

function baseline(ix: ObsIndex, key: string, t: number): Base {
  const rows: { v: number; sl: Slot }[] = [];
  for (const sl of ix.due(key, t - BASE_FROM, t - BASE_TO)) {
    const o = known(sl, t);
    if (o && !o.est) rows.push({ v: o.added, sl });
  }
  const xs = rows.map((r) => r.v);
  const mean = median(xs); // the median, so one past disruption in the window does not become the new normal
  const sunRows = rows.filter((r) => isSun(r.sl.due));
  const sunday = sunRows.length >= 5 ? Math.max(0, median(sunRows.map((r) => r.v)) - median(rows.filter((r) => !isSun(r.sl.due)).map((r) => r.v))) : 0;
  const byParty = new Map<string, number>();
  const groups = new Map<string, number[]>();
  for (const r of rows) {
    const vs = groups.get(r.sl.party);
    const v = r.v - (isSun(r.sl.due) ? sunday : 0);
    if (vs) vs.push(v);
    else groups.set(r.sl.party, [v]);
  }
  for (const [p, vs] of groups) if (vs.length >= 5) byParty.set(p, median(vs));
  const b: Base = { n: rows.length, mean, sd: 1, bigRate: xs.length ? xs.filter((x) => x >= 100).length / xs.length : 0, byParty, sunday };
  const res = rows.map((r) => r.v - expected(b, r.sl));
  b.sd = robustSd(res);
  return b;
}
/** what the network knows at time t about shipments due at this place/step in (from, to] */
function bucket(ix: ObsIndex, key: string, kind: Exclude<IncidentKind, 'carrier'>, from: number, to: number, t: number, base: Base) {
  let n = 0,
    sum = 0,
    nEst = 0,
    nSilent = 0,
    big = 0,
    elevated = 0;
  const thr = KIND[kind].thr;
  for (const sl of ix.due(key, from, to)) {
    const o = known(sl, t);
    const exp = expected(base, sl);
    let v: number;
    if (o) {
      v = o.added - exp;
      if (o.est) nEst++;
      if (o.added >= 90) big++;
    } else if (sl.gapAt <= t) continue;
    else if (sl.readyAt <= t && t - sl.due > 8 * H) {
      // it should have happened by now and nobody has said anything: it is at least this late
      const lb = Math.min(CAP[kind], (t - sl.due) / H - 8);
      v = Math.max(0, lb - exp);
      if (v > 4) nSilent++;
      if (lb >= 90) big++;
    } else v = 0; // no news yet: assume normal
    if (v >= thr * 0.6) elevated++;
    n++;
    sum += v;
  }
  return { n, excess: n ? sum / n : 0, nEst, nSilent, big, elevated };
}
const binomTail = (n: number, k: number, p: number) => {
  // P(X >= k) for X ~ Binomial(n, p)
  let c = 1,
    below = 0;
  for (let i = 0; i < k; i++) {
    below += c * p ** i * (1 - p) ** (n - i);
    c = (c * (n - i)) / (i + 1);
  }
  return Math.max(0, 1 - below);
};

/** scans arrival windows from a few days back to a few days ahead, and returns the strongest one */
function placeSignal(ix: ObsIndex, key: string, t: number, gated = true, baseIn?: Base): (Signal & { ok: boolean }) | null {
  const m = ix.meta.get(key)!;
  const cfg = KIND[m.kind];
  const base = baseIn ?? baseline(ix, key, t);
  if (base.n < 12) return null;
  let best: (Signal & { ok: boolean }) | null = null;
  const w = cfg.windowD * D;
  for (let off = -4; off + cfg.windowD <= 6; off++) {
    const from = t + off * D,
      to = from + w;
    const b = bucket(ix, key, m.kind, from, to, t, base);
    if (b.n < 4) continue;
    let z = b.excess / (base.sd / Math.sqrt(b.n));
    // several shipments must each be clearly late: one outlier is not an incident
    let ok = b.excess >= cfg.thr && z >= 4 && b.elevated >= 3 && b.elevated / b.n >= 0.35;
    if (m.kind === 'roll') {
      // rolled sailings are rare and huge, so count them instead of averaging
      const tail = binomTail(b.n, b.big, Math.max(0.03, base.bigRate));
      ok = b.big >= 3 && tail < 0.002;
      z = ok ? Math.max(4, Math.min(9, -Math.log10(Math.max(1e-9, tail)) * 1.4)) : Math.min(z, 3);
    }
    if (!best || (ok && !best.ok) || (ok === best.ok && z > best.z))
      best = { key, kind: m.kind, loc: m.loc, code: m.code, recentH: base.mean + b.excess, baseH: base.mean, excessH: b.excess, n: b.n, nEst: b.nEst, nSilent: b.nSilent, z, from, to, ok };
  }
  if (!best) return null;
  if (gated && !best.ok) return null;
  return best;
}

function carrierSignals(ix: ObsIndex, t: number): Signal[] {
  const by = new Map<string, number[]>();
  for (const [key, m] of ix.meta) {
    if (!((m.kind === 'port' && m.code === 'ARRIVED') || m.kind === 'road')) continue;
    const rows: { party: string; added: number }[] = [];
    for (const sl of ix.due(key, t - 34 * D, t)) {
      const o = known(sl, t);
      if (o && !o.est && o.t > t - 30 * D) rows.push({ party: sl.party, added: o.added });
    }
    if (rows.length < 8) continue;
    const mean = rows.reduce((a, o) => a + o.added, 0) / rows.length;
    for (const o of rows) {
      let a = by.get(o.party);
      if (!a) by.set(o.party, (a = []));
      a.push(o.added - mean);
    }
  }
  const out: Signal[] = [];
  for (const [party, res] of by) {
    const s = stat(res);
    if (s.n < 15) continue;
    const z = s.mean / Math.max(0.3, s.sd / Math.sqrt(s.n));
    const road = PARTY[party]?.kind === 'road';
    if (s.mean >= (road ? 2 : 10) && z >= 4) out.push({ key: `carrier|${party}`, kind: 'carrier', party, recentH: s.mean, baseH: 0, excessH: s.mean, n: s.n, nEst: 0, nSilent: 0, z, from: t - 30 * D, to: t });
  }
  return out;
}

const lateThr = (s: ShipmentState) => shipSla(s).etaDriftH;

export function computeRadar(ix: ObsIndex, own: ShipmentState[], t: number, withAffected = true, withSeries = withAffected): RadarState {
  const signals: Signal[] = [];
  const levels: Level[] = [];
  for (const key of ix.byKey.keys()) {
    const s = placeSignal(ix, key, t, false);
    if (!s) continue;
    if (s.ok) signals.push(s);
    if (s.kind !== 'carrier' && s.loc) levels.push({ loc: s.loc, kind: s.kind, code: s.code!, nowH: +s.recentH.toFixed(1), normalH: +s.baseH.toFixed(1), excessH: +s.excessH.toFixed(1), n: s.n, flagged: s.ok });
  }
  const carriers = carrierSignals(ix, t);
  signals.push(...carriers);
  // one incident per (kind, place): the strongest step is the headline
  const groups = new Map<string, Signal[]>();
  for (const s of signals) {
    const id = `inc:${s.kind}:${s.loc ?? s.party}`;
    groups.set(id, [...(groups.get(id) ?? []), s]);
  }
  const incidents: Incident[] = [];
  for (const [id, sigs] of groups) {
    const lead = [...sigs].sort((a, b) => b.z - a.z)[0];
    const kind = lead.kind;
    const place = kind === 'carrier' ? PARTY[lead.party!]?.name ?? lead.party! : LOC[lead.loc!]?.name ?? lead.loc!;
    const thr = kind === 'carrier' ? (PARTY[lead.party!]?.kind === 'road' ? 2 : 10) : KIND[kind].thr;
    const series: Incident['series'] = [];
    if (kind !== 'carrier' && withSeries) {
      const base = baseline(ix, lead.key, t);
      for (let d = 30; d >= 0; d--) series.push({ t: t - d * D, h: +(placeSignal(ix, lead.key, t - d * D, false, base)?.excessH ?? 0).toFixed(1) });
    }
    let startedAt = t;
    for (let i = series.length - 1; i >= 0 && series[i].h >= thr * 0.6; i--) startedAt = series[i].t;
    const inc: Incident = {
      id,
      kind,
      loc: lead.loc,
      party: lead.party,
      title: kind === 'carrier' ? `${place} is running behind its peers` : `${KIND_LABEL[kind]} at ${place}`,
      place,
      excessH: +lead.excessH.toFixed(1),
      normalH: +lead.baseH.toFixed(1),
      nowH: +lead.recentH.toFixed(1),
      n: lead.n,
      nEst: lead.nEst,
      nSilent: lead.nSilent,
      z: +lead.z.toFixed(1),
      windowFrom: lead.from,
      windowTo: lead.to,
      code: lead.code,
      locs: lead.loc ? [lead.loc] : [],
      startedAt,
      severity: 'medium',
      series,
      thresholdH: thr,
      affected: [],
      clients: [],
      unadvised: 0,
      newlyLate: 0,
    };
    if (withAffected) {
      for (const s of own) {
        if (s.actualDelivery) continue;
        const drift = s.driftH;
        for (const l of s.legs) {
          let hit: { dueAt: number; advised: boolean } | null = null;
          if (kind === 'carrier') {
            const end = l.milestones[l.milestones.length - 1];
            if (l.partyId === lead.party && end.act == null && (l.mode === 'ocean' || l.mode === 'road')) hit = { dueAt: end.est ?? end.plannedAt + drift * H, advised: end.est != null };
          } else
            l.milestones.forEach((m, mi) => {
              if (hit || m.act != null || m.locationId !== lead.loc) return;
              if (kindOf(l.mode, m.code, mi === l.milestones.length - 1) !== kind) return;
              hit = { dueAt: m.est ?? m.plannedAt + drift * H, advised: m.est != null };
            });
          if (!hit) continue;
          const h = hit as { dueAt: number; advised: boolean };
          const days = (h.dueAt - t) / D;
          if (days < -3 || days > 28) continue;
          const fade = kind === 'carrier' ? 1 : Math.exp(-Math.max(0, days) / KIND[kind].fadeD);
          const addH = h.advised ? 0 : +(lead.excessH * fade).toFixed(1);
          if (!h.advised && addH < 2) continue;
          const thrL = lateThr(s);
          inc.affected.push({ sid: s.id, ref: s.plan.ref, clientId: s.plan.clientId, premium: CLIENT[s.plan.clientId]?.sla === 'premium', legSeq: l.seq, dueAt: h.dueAt, addH, advised: h.advised, alreadyLate: drift > thrL, willGoLate: drift <= thrL && drift + addH > thrL });
          break;
        }
      }
      inc.affected.sort((a, b) => a.dueAt - b.dueAt);
      inc.clients = [...new Set(inc.affected.map((a) => a.clientId))];
      inc.unadvised = inc.affected.filter((a) => !a.advised).length;
      inc.newlyLate = inc.affected.filter((a) => a.willGoLate).length;
    }
    const weight = lead.excessH / thr;
    const exposure = inc.affected.length;
    const premium = inc.affected.some((a) => a.premium && !a.advised);
    inc.severity = exposure >= 8 || (premium && exposure >= 2) || weight >= 4 ? 'critical' : exposure >= 3 || weight >= 2.5 || premium ? 'high' : exposure >= 1 ? 'medium' : 'low';
    incidents.push(inc);
  }
  // several corridors slowing down in one country at once is one story, not six
  const COUNTRY: Record<string, string> = { IN: 'India', DE: 'Germany', US: 'the United States', NL: 'the Netherlands' };
  const roadBy = new Map<string, Incident[]>();
  for (const i of incidents) if (i.kind === 'road' && i.loc) roadBy.set(LOC[i.loc].country, [...(roadBy.get(LOC[i.loc].country) ?? []), i]);
  for (const [country, list] of roadBy) {
    if (list.length < 3) continue;
    const lead = [...list].sort((a, b) => b.z - a.z)[0];
    const seen = new Set<string>();
    const affected = list.flatMap((i) => i.affected).filter((a) => (seen.has(a.sid) ? false : (seen.add(a.sid), true))).sort((a, b) => a.dueAt - b.dueAt);
    const merged: Incident = {
      ...lead,
      id: `inc:road:${country}`,
      title: `Road slowdown across ${COUNTRY[country] ?? country} (${list.length} corridors)`,
      place: COUNTRY[country] ?? country,
      locs: list.map((i) => i.loc!),
      excessH: +(list.reduce((a, i) => a + i.excessH, 0) / list.length).toFixed(1),
      n: list.reduce((a, i) => a + i.n, 0),
      startedAt: Math.min(...list.map((i) => i.startedAt)),
      affected,
      clients: [...new Set(affected.map((a) => a.clientId))],
      unadvised: affected.filter((a) => !a.advised).length,
      newlyLate: affected.filter((a) => a.willGoLate).length,
      severity: list.some((i) => i.severity === 'critical') ? 'critical' : 'high',
    };
    for (const i of list) incidents.splice(incidents.indexOf(i), 1);
    incidents.push(merged);
  }
  const order: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };
  incidents.sort((a, b) => order[a.severity] - order[b.severity] || b.affected.length - a.affected.length || b.z - a.z);
  return { at: t, levels, incidents, signals, scanned: ix.byKey.size + ix.parties.size, journeys: ix.journeys };
}

/** When the radar first warned about each exception (RADAR_RAISED), so its SLA clock is the same for everyone. */
export function radarRaisedAt(events: KernelEvent[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const e of events) if (e.type === 'RADAR_RAISED' && !m.has(e.exceptionId)) m.set(e.exceptionId, e.recordedAt);
  return m;
}
/** The exceptions the radar raises: one per own shipment it expects to go late that the carrier has not
 *  advised. One definition for the browser (kernel.tsx) and the server worker (server/worker). */
export function radarHits(radar: RadarState | null, raisedAt: Map<string, number>, now: number): { shipmentId: string; rule: string; hit: RuleHit }[] {
  const out: { shipmentId: string; rule: string; hit: RuleHit }[] = [];
  const seen = new Set<string>();
  for (const inc of radar?.incidents ?? [])
    for (const a of inc.affected) {
      if (!a.willGoLate || a.advised || seen.has(a.sid)) continue;
      seen.add(a.sid);
      out.push({
        shipmentId: a.sid,
        rule: 'RADAR',
        hit: {
          legSeq: a.legSeq,
          incidentId: inc.id,
          openedAt: raisedAt.get(`exc:${a.sid}:RADAR:${a.legSeq}`) ?? Math.floor(now / 60_000) * 60_000,
          severity: a.premium ? 'high' : 'medium',
          title: inc.kind === 'carrier' ? `Carrier risk: ${inc.title}` : `Heading into trouble: ${inc.title}`,
          detail: `Expect about +${Math.round(a.addH)} h ${inc.kind === 'carrier' ? `on the ${inc.place} leg` : `at ${inc.place}`}, which would make this delivery late. The network is running ${Math.round(inc.excessH)} h over normal there (${inc.n} shipments observed). The carrier has not revised its estimate yet.`,
        },
      });
    }
  return out;
}

// ---------------- the answer key (only possible because the world is simulated) ----------------
const SHOCK_KINDS: Record<Shock['kind'], IncidentKind[]> = {
  'Port strike': ['port'],
  'Typhoon / storm': ['port'],
  'Customs system outage': ['customs'],
  'Airport capacity crunch': ['aircap'],
};

function truthMeasure(W: World, kind: IncidentKind, loc: string, t: number): number {
  if (kind === 'port') return W.port(loc, t);
  if (kind === 'roll') return W.rollProb(loc, t) * 168;
  if (kind === 'customs') return W.customs(loc, t);
  if (kind === 'aircap') return W.offloadProb(loc, t) * 28;
  if (kind === 'road') {
    // the simulated world's answer key: its roads are the simulator's own lanes, not the workspace's lane book
    const legs = PROFILES.flatMap((p) => p.legs).filter((l) => l.mode === 'road' && l.to === loc);
    return legs.length ? legs.reduce((a, l) => a + W.road(l.from, l.to, t), 0) / legs.length : 0;
  }
  return 0;
}
/** how far the hidden world really is above its own recent normal at this place, in hours */
export function truthExcess(W: World, kind: IncidentKind, loc: string, t: number): number {
  let base = 0,
    n = 0;
  for (let d = 45; d >= 6; d -= 3) {
    base += truthMeasure(W, kind, loc, t - d * D);
    n++;
  }
  return truthMeasure(W, kind, loc, t) - base / n;
}

/** what the hidden world is really doing where an incident was flagged, over the arrivals the evidence is about */
export function truthFor(W: World, inc: Incident): { excessH: number; shock: Shock | null } | null {
  if (inc.kind === 'carrier' || !inc.loc) return null;
  let best = -Infinity;
  for (let i = 0; i <= 6; i++) best = Math.max(best, truthExcess(W, inc.kind, inc.loc, inc.windowFrom + ((inc.windowTo - inc.windowFrom) * i) / 6));
  const shock = W.shocks(inc.windowFrom - 2 * D, inc.windowTo).find((s) => inc.locs.includes(s.loc) && SHOCK_KINDS[s.kind].includes(inc.kind === 'roll' ? 'port' : inc.kind)) ?? null;
  return { excessH: best, shock };
}

export interface TruthRow {
  shock: Shock;
  kinds: IncidentKind[];
  trafficked: boolean;
  caught: boolean;
  detectedAt?: number;
  delayD?: number;
}
export interface Backtest {
  days: number;
  shocks: TruthRow[];
  caught: number;
  total: number;
  medianDelayD: number | null;
  incidentDays: number;
  trueDays: number; // incident-days on which the hidden world really was elevated
  precision: number | null;
}

/** Replays the radar day by day over the last `days` and scores it against the simulator's hidden events. */
export async function backtest(ix: ObsIndex, W: World, now: number, days = 60): Promise<Backtest> {
  const daily: { t: number; inc: Set<string> }[] = [];
  let incidentDays = 0,
    trueDays = 0;
  const trafficked = new Set<string>();
  for (const m of ix.meta.values()) trafficked.add(`${m.kind}:${m.loc}`);
  const allShocks = W.shocks(now - (days + 12) * D, now);
  for (let d = days; d >= 0; d--) {
    const t = now - d * D;
    if (d % 3 === 0) await new Promise((r) => setTimeout(r, 0));
    const r = computeRadar(ix, [], t, false);
    const set = new Set<string>();
    for (const i of r.incidents) {
      if (i.kind === 'carrier' || !i.loc) continue;
      for (const l of i.locs) set.add(`${i.kind}:${l}`);
      incidentDays++;
      const nearShock = allShocks.some((s) => s.loc === i.loc && SHOCK_KINDS[s.kind].includes(i.kind) && t >= s.start - 6 * D && t <= s.end + 8 * D);
      if (nearShock || truthExcess(W, i.kind, i.loc, t) >= KIND[i.kind].thr * 0.5 || truthExcess(W, i.kind, i.loc, t + 4 * D) >= KIND[i.kind].thr * 0.5) trueDays++;
    }
    daily.push({ t, inc: set });
  }
  const rows: TruthRow[] = [];
  for (const s of allShocks) {
    if (s.end < now - days * D || s.start > now) continue;
    const kinds = SHOCK_KINDS[s.kind].filter((k) => trafficked.has(`${k}:${s.loc}`));
    const row: TruthRow = { shock: s, kinds, trafficked: kinds.length > 0, caught: false };
    if (row.trafficked) {
      const hit = daily.find((x) => x.t >= s.start - 6 * D && x.t <= s.end + 6 * D && kinds.some((k) => x.inc.has(`${k}:${s.loc}`)));
      if (hit) {
        row.caught = true;
        row.detectedAt = hit.t;
        row.delayD = +((hit.t - s.start) / D).toFixed(1);
      }
    }
    rows.push(row);
  }
  const scored = rows.filter((r) => r.trafficked);
  const delays = scored.filter((r) => r.caught).map((r) => r.delayD!).sort((a, b) => a - b);
  return {
    days,
    shocks: rows,
    caught: scored.filter((r) => r.caught).length,
    total: scored.length,
    medianDelayD: delays.length ? delays[Math.floor(delays.length / 2)] : null,
    incidentDays,
    trueDays,
    precision: incidentDays ? trueDays / incidentDays : null,
  };
}
