// Prediction quality: how good the estimates have been, carriers' and the OS's own, judged the same way.
//
// Carriers: every estimate a carrier sent for a step (a MILESTONE event marked EST) is compared with the
// actual time of that step, once it happened. Only estimates sent at least a day ahead count, so a carrier
// is not credited for "estimating" what was already happening. Error is estimate minus actual: negative
// means the step happened later than the carrier said, which is an optimistic estimate.
// The OS: its predicted delivery is replayed from the event log as it stood 3 days and 1 day before each
// delivery, and compared with the actual delivery the same way.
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
const med = (xs: number[]) => {
  const a = [...xs].sort((x, y) => x - y);
  return a.length ? (a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2) : NaN;
};
const quant = (xs: number[], p: number) => {
  const a = [...xs].sort((x, y) => x - y);
  return a.length ? a[Math.min(a.length - 1, Math.max(0, Math.floor(p * (a.length - 1))))] : NaN;
};
export function stats(errs: number[]): Stats {
  return { n: errs.length, biasH: med(errs), q1: quant(errs, 0.25), q3: quant(errs, 0.75), maeH: med(errs.map(Math.abs)), within: errs.length ? errs.filter((e) => Math.abs(e) <= WITHIN_H).length / errs.length : NaN };
}
export const laneName = (from: string, to: string) => `${LOC[from]?.name ?? from} → ${LOC[to]?.name ?? to}`;

/** Every carrier estimate sent at least a day ahead of a step that has since happened. */
export function carrierErrors(ships: Iterable<ShipmentState>): Err[] {
  const out: Err[] = [];
  for (const s of ships) {
    const ests = s.events.filter((e): e is Extract<KernelEvent, { type: 'MILESTONE' }> => e.type === 'MILESTONE' && e.classifier === 'EST');
    if (!ests.length) continue;
    // estimates by leg and step once (#1472), not scanned for every milestone
    const byStep = new Map<string, typeof ests>();
    for (const e of ests) {
      const key = `${e.legSeq} ${e.code}`;
      const held = byStep.get(key);
      if (held) held.push(e);
      else byStep.set(key, [e]);
    }
    for (const leg of s.legs) {
      for (const m of leg.milestones) {
        if (m.act == null) continue;
        for (const e of byStep.get(`${leg.seq} ${m.code}`) ?? []) {
          const leadH = (m.act - e.recordedAt) / H;
          if (leadH < LEAD_MIN_H) continue;
          out.push({ who: leg.partyId, lane: laneName(leg.from, leg.to), leadH, errH: (e.at - m.act) / H, sid: s.id });
        }
      }
    }
  }
  return out;
}

/** The OS's predicted delivery as it stood `leadsH` before each delivery, replayed from the log. */
export function osErrors(ships: Iterable<ShipmentState>, project: (events: KernelEvent[], asOf: number) => ShipmentState | undefined, leadsH = [72, 24]): Err[] {
  const out: Err[] = [];
  for (const s of ships) {
    if (s.actualDelivery == null) continue;
    const main = s.legs.find((l) => l.mode === primaryMode(s)) ?? s.legs[0];
    for (const lead of leadsH) {
      const asOf = s.actualDelivery - lead * H;
      if (asOf <= s.createdAt) continue;
      const then = project(s.events, asOf);
      if (!then || then.actualDelivery != null) continue;
      out.push({ who: 'OS', lane: laneName(main.from, main.to), leadH: lead, errH: (then.predictedEta - s.actualDelivery) / H, sid: s.id });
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
