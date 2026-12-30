// Prediction quality: how good the estimates have been, carriers' and the OS's own, judged the same way.
//
// Carriers: every estimate a carrier sent for a step (a MILESTONE event marked EST) is compared with the
// actual time of that step, once it happened. Only estimates sent at least a day ahead count, so a carrier
// is not credited for "estimating" what was already happening. Error is estimate minus actual: negative
// means the step happened later than the carrier said, which is an optimistic estimate.
// The OS: its predicted delivery is replayed from the event log as it stood 3 days and 1 day before the
// planned delivery — the same moments predkeep.ts keeps a live prediction at (#1447), so an older
// shipment with nothing kept is judged at the moment a kept one would have been said, not at a moment
// picked knowing when it actually delivered — and compared with the actual delivery the same way.
// Each group shows its median error (bias), the middle half of errors, the median absolute error and the
// share within 12 hours, with the number of estimates behind it. Too few estimates and nothing is claimed.
import type { KernelEvent, ShipmentState } from './types';
import { PARTY, LOC } from './ref';
import { primaryMode } from './analytics';

const H = 3600_000;
export const MIN_N = 8;
export const LEAD_MIN_H = 24;
export const WITHIN_H = 12;

export interface Err {
  who: string; // carrier id, or 'OS'
  lane: string; // from → to of the leg (carrier) or of the main leg (OS)
  leadH: number;
  errH: number; // estimate minus actual
  sid: string;
}
export interface Stats {
  n: number;
  biasH: number; // median error
  q1: number;
  q3: number;
  maeH: number; // median absolute error
  within: number; // share within ±WITHIN_H
}
const medOf = (a: number[]) => (a.length ? (a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2) : NaN);
export function stats(errs: number[]): Stats {
  // one sort for the median and both quartiles, one for the absolute errors (#1472): the same
  // picks from the same sorted errors as sorting afresh for each
  const a = [...errs].sort((x, y) => x - y);
  const quant = (p: number) => (a.length ? a[Math.min(a.length - 1, Math.max(0, Math.floor(p * (a.length - 1))))] : NaN);
  let within = 0;
  for (const e of errs) if (Math.abs(e) <= WITHIN_H) within++;
  return { n: errs.length, biasH: medOf(a), q1: quant(0.25), q3: quant(0.75), maeH: medOf(errs.map(Math.abs).sort((x, y) => x - y)), within: errs.length ? within / errs.length : NaN };
}
export const laneName = (from: string, to: string) => `${LOC[from]?.name ?? from} → ${LOC[to]?.name ?? to}`;

/** Every carrier estimate sent at least a day ahead of a step that has since happened. */
export function carrierErrors(ships: Iterable<ShipmentState>): Err[] {
  const out: Err[] = [];
  // lane names repeat across shipments (#1472): cache by the leg's two ends,
  // and only build one for a leg that actually yields an error
  const lanes = new Map<string, Map<string, string>>();
  for (const s of ships) {
    const ests: Extract<KernelEvent, { type: 'MILESTONE' }>[] = [];
    for (const e of s.events) if (e.type === 'MILESTONE' && e.classifier === 'EST') ests.push(e);
    if (!ests.length) continue;
    // A shipment carries a handful of estimates, so scanning them per
    // milestone beats building a map with a string key per estimate and per
    // milestone (#1472); only a shipment with many estimates gets the map.
    // Either way estimates are visited in their original order per step.
    let byStep: Map<string, typeof ests> | undefined;
    if (ests.length > 16) {
      byStep = new Map();
      for (const e of ests) {
        const key = `${e.legSeq} ${e.code}`;
        const held = byStep.get(key);
        if (held) held.push(e);
        else byStep.set(key, [e]);
      }
    }
    for (const leg of s.legs) {
      let lane: string | undefined;
      for (const m of leg.milestones) {
        if (m.act == null) continue;
        for (const e of byStep ? byStep.get(`${leg.seq} ${m.code}`) ?? [] : ests) {
          if (!byStep && (e.legSeq !== leg.seq || e.code !== m.code)) continue;
          const leadH = (m.act - e.recordedAt) / H;
          if (leadH < LEAD_MIN_H) continue;
          if (lane == null) {
            let byTo = lanes.get(leg.from);
            if (!byTo) lanes.set(leg.from, (byTo = new Map()));
            lane = byTo.get(leg.to);
            if (lane == null) byTo.set(leg.to, (lane = laneName(leg.from, leg.to)));
          }
          out.push({ who: leg.partyId, lane, leadH, errH: (e.at - m.act) / H, sid: s.id });
        }
      }
    }
  }
  return out;
}

/** The OS's predicted delivery as it stood `leadsH` before the planned delivery, replayed from the log. */
export function osErrors(ships: Iterable<ShipmentState>, project: (events: KernelEvent[], asOf: number) => ShipmentState | undefined, leadsH = [72, 24]): Err[] {
  const out: Err[] = [];
  for (const s of ships) {
    if (s.actualDelivery == null || !Number.isFinite(s.plannedEta)) continue;
    const main = s.legs.find((l) => l.mode === primaryMode(s)) ?? s.legs[0];
    const lane = laneName(main.from, main.to);
    for (const lead of leadsH) {
      const asOf = s.plannedEta - lead * H;
      if (asOf <= s.createdAt) continue;
      const then = project(s.events, asOf);
      if (!then || then.actualDelivery != null) continue;
      out.push({ who: 'OS', lane, leadH: lead, errH: (then.predictedEta - s.actualDelivery) / H, sid: s.id });
    }
  }
  return out;
}

export interface Row {
  key: string;
  label: string;
  st: Stats;
  verdict: 'optimistic' | 'pessimistic' | 'about right' | 'too few';
}
/** Grouped and judged: a bias is called only when the middle half of errors sits on one side of zero. */
export function group(errs: Err[], by: (e: Err) => string, label: (k: string) => string): Row[] {
  const m = new Map<string, number[]>();
  for (const e of errs) {
    const key = by(e);
    const held = m.get(key);
    if (held) held.push(e.errH);
    else m.set(key, [e.errH]);
  }
  return [...m.entries()]
    .map(([key, xs]) => {
      const st = stats(xs);
      const verdict: Row['verdict'] = st.n < MIN_N ? 'too few' : st.q3 < 0 ? 'optimistic' : st.q1 > 0 ? 'pessimistic' : 'about right';
      return { key, label: label(key), st, verdict };
    })
    .sort((a, b) => Number(a.verdict === 'too few') - Number(b.verdict === 'too few') || b.st.maeH - a.st.maeH);
}
export const carrierLabel = (id: string) => (id === 'OS' ? 'This OS (predicted delivery)' : PARTY[id]?.name ?? id);
