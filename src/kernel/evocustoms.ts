// Hours to clear customs (#844): the third thing Evolution improves. One question per shipment, asked when its arrival
// is reported, about an outcome the log already holds: when it cleared. Written by people and frozen like the rest of
// the test. It spends nothing and contacts nobody.
import { features, type FeatureCtx, type Features, HistCache, NetIndex } from './features';
import { D, H } from './ids';
import type { KernelEvent, MilestoneState, ShipmentState } from './types';

/** the function a customs module defines: takes the facts, returns hours from arrival to clearance */
export const CUSTOMS_FN = 'predictClearanceH';

export interface Added {
  addedH: number;
  n: number;
}
export interface CustomsFeatures extends Features {
  customs: {
    place: string;
    mode: string;
    plannedH: number; // planned hours from arrival to clearance
    here: Added; // mean hours over plan of clearances at this place in the last 14 days
    usual: Added; // the same over the last 180 days
    client: Added; // this client's own clearances over the last 180 days, anywhere
  };
}
export const CUSTOMS_DOC = `f.customs {place, mode, plannedH = planned hours from arrival to clearance, and three {addedH, n}, each the mean hours OVER PLAN of n clearances finished before this one arrived (0 when n is 0): here = this place, last 14 days; usual = this place, last 180 days; client = this client anywhere, last 180 days (document quality shows up there)}.`;

/** the customs step of a leg and the step before it, which is when the wait starts */
export function customsStep(s: Pick<ShipmentState, 'legs'>): { leg: ShipmentState['legs'][number]; from: MilestoneState; clear: MilestoneState }[] {
  return s.legs.flatMap((leg) => {
    const k = leg.milestones.findIndex((m) => m.code === 'CUSTOMS_CLEARED');
    return k > 0 && leg.milestones[k - 1].act != null ? [{ leg, from: leg.milestones[k - 1], clear: leg.milestones[k] }] : [];
  });
}

/** Past clearances, so that a question about one shipment sees only those finished before it was asked. */
export class ClearIndex {
  // `at` is when the clearance was reported, which can be hours after it happened: nobody knew before
  private by = new Map<string, { at: number; over: number }[]>();
  constructor(ships: Iterable<ShipmentState>) {
    for (const s of ships)
      for (const { leg, from, clear } of customsStep(s)) {
        if (clear.act == null) continue;
        const r = { at: clear.actRecordedAt ?? clear.act, over: (clear.act - from.act! - (clear.plannedAt - from.plannedAt)) / H };
        for (const k of [`p|${clear.locationId}|${leg.mode}`, `c|${s.plan.clientId}`]) this.by.set(k, [...(this.by.get(k) ?? []), r]);
      }
    for (const v of this.by.values()) v.sort((a, b) => a.at - b.at);
  }
  ask(key: string, from: number, to: number): Added {
    let n = 0,
      sum = 0;
    for (const r of this.by.get(key) ?? []) {
      if (r.at >= to) break;
      if (r.at >= from) n++, (sum += r.over);
    }
    return { addedH: n ? +(sum / n).toFixed(1) : 0, n };
  }
}

type Step = ReturnType<typeof customsStep>[number];
export function customsFeatures(s: ShipmentState, { leg, from, clear }: Step, at: number, ctx: FeatureCtx, idx: ClearIndex): CustomsFeatures {
  const place = `p|${clear.locationId}|${leg.mode}`;
  return {
    ...features(s, at, ctx),
    customs: {
      place: clear.locationId,
      mode: leg.mode,
      plannedH: +((clear.plannedAt - from.plannedAt) / H).toFixed(1),
      here: idx.ask(place, at - 14 * D, at),
      usual: idx.ask(place, at - 180 * D, at),
      client: idx.ask(`c|${s.plan.clientId}`, at - 180 * D, at),
    },
  };
}

/** When the arrival was reported: the moment the question is asked. Null when the clearance was known by then. */
export function askedAt(evs: KernelEvent[], s: Step): number | null {
  const said = (code: string) => evs.find((e) => e.type === 'MILESTONE' && e.classifier === 'ACT' && e.code === code && e.legSeq === s.leg.seq)?.recordedAt;
  const at = said(s.from.code);
  const done = said(s.clear.code);
  return at == null || done == null || done <= at || s.clear.act! <= at ? null : at;
}

export interface Clearing {
  id: string;
  ref: string;
  place: string;
  arrivedAt: number;
  plannedH: number;
  f: CustomsFeatures;
}
/** something after this step was reported, so it has cleared even if nobody said so: a missed report is not a wait */
const movedOn = (s: ShipmentState, x: Step) => s.legs.some((l) => (l.seq > x.leg.seq ? l.milestones : l.seq === x.leg.seq ? l.milestones.slice(l.milestones.indexOf(x.clear) + 1) : []).some((m) => m.act != null));
/** Shipments that have arrived and are waiting for customs, with the facts as at their arrival, as the test asks it. */
export function clearingNow(ships: Iterable<ShipmentState>, all: ShipmentState[], now: number): Clearing[] {
  const wait = [...ships].flatMap((s) => (s.actualDelivery ? [] : customsStep(s).filter((x) => x.clear.act == null && x.from.act! <= now && !movedOn(s, x)).map((x) => ({ s, x }))));
  if (!wait.length) return [];
  const idx = new ClearIndex(all);
  const ctx = { hc: new HistCache(all.filter((s) => s.actualDelivery)), net: new NetIndex(all) };
  return wait.map(({ s, x }) => {
    const f = customsFeatures(s, x, x.from.actRecordedAt ?? x.from.act!, ctx, idx);
    return { id: s.id, ref: s.plan.ref, place: x.clear.locationId, arrivedAt: x.from.act!, plannedH: f.customs.plannedH, f };
  });
}
