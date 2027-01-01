// What-if network changes (#102): move part of a lane's volume to another route or carrier and compare.
//
// Each option is a leg: a mode, a from, a to and, optionally, one carrier. Its figures come from the delivered
// legs on it in the window (or, where it has none, nothing is guessed and the screen says so):
//
//   transit time        median, with the 10th and 90th percentile, days from the leg's first step to its last
//   late legs           share past the leg's delay allowance, with its 95% range
//   days late           mean days late among the late legs
//   cost                median contract cost of a leg (rate cards, as freight audit prices it), with how many legs
//                       had a price; measured from contracts
//   emissions           a typical shipment's CO2e on the option (kernel/carbon.ts), an estimate
//
// A change moves a share of the lane's monthly volume to the alternative. The monthly figures are the
// volume-weighted mix of the two options: contract cost (measured), expected late shipments with their range,
// the lateness they are expected to cost at the stated cost of a day late (an estimate) and emissions (an
// estimate); the three are shown side by side, never added together. Legs before or after the changed leg are
// assumed unchanged. Moving nothing, or moving to the same option, changes nothing.
import type { Mode, ShipmentState } from './types';
import type { CardState, LegContract } from './audit';
import { conv, legContract } from './audit';
import type { LoadState } from './orders';
import { legSla } from './sla';
import { legTransitDays, wilson } from './metrics';
import { quoteCo2 } from './carbon';

const H = 3600_000;
export interface Option {
  mode: Mode;
  from: string;
  to: string;
  partyId?: string; // one carrier; any carrier on the leg when absent
}
export interface OptionStats {
  option: Option;
  legs: number;
  transitP50: number | null; // days
  transitP10: number | null;
  transitP90: number | null;
  lateShare: number | null;
  lateLo: number | null;
  lateHi: number | null;
  daysWhenLate: number | null;
  costInr: number | null; // median contract cost of a leg
  priced: number;
  co2Kg: number | null;
}
const legInr = (e: LegContract) => e.expected.reduce((a, x) => a + conv(x.amount, x.ccy, 'INR'), 0);
export const sameOption = (a: Option, b: Option) => a.mode === b.mode && a.from === b.from && a.to === b.to && (a.partyId ?? '') === (b.partyId ?? '');

/**
 * Lane figures already worked out, shared by the pathways of one programme (#1472: at 10,000
 * shipments a programme asked for 103 options over 43 distinct lanes, pricing 93,679 legs).
 * One cache belongs to one set of shipments, cards and loads; `since` is part of the key.
 * Only `co2Kg` depends on the typical weight, so it is worked out again on a hit.
 */
export type OptionStatsCache = Map<string, { stats: Omit<OptionStats, 'option' | 'co2Kg'>; carrier: string | undefined }>;

/** What the delivered legs on an option show, since `since`. `weightKg` is the typical shipment for the emissions estimate. */
export function optionStats(ships: Iterable<ShipmentState>, o: Option, since: number, cards: Map<string, CardState>, loads: Map<string, LoadState>, weightKg: number, cache?: OptionStatsCache): OptionStats {
  const key = `${o.mode}|${o.from}|${o.to}|${o.partyId ?? ''}|${since}`;
  const hit = cache?.get(key);
  if (hit) return { option: o, ...hit.stats, co2Kg: hit.carrier && weightKg > 0 ? quoteCo2(hit.carrier, o.mode, o.from, o.to, weightKg).kg : null };
  const transit: number[] = [];
  const costs: number[] = [];
  let late = 0,
    days = 0,
    carrier = o.partyId;
  for (const s of ships)
    for (const l of s.legs) {
      if (l.mode !== o.mode || l.from !== o.from || l.to !== o.to || (o.partyId && l.partyId !== o.partyId)) continue;
      const end = l.milestones[l.milestones.length - 1];
      const legDays = legTransitDays(l);
      if (end.act == null || legDays == null || end.act < since) continue;
      carrier ??= l.partyId;
      transit.push(legDays);
      const lateH = (end.act - end.plannedAt) / H;
      if (lateH > legSla(l).etaDriftH) (late++, (days += lateH / 24));
      const lc = legContract(s, l.seq, cards, loads);
      if (lc.source !== 'none') costs.push(legInr(lc));
    }
  const n = transit.length;
  const [lo, hi] = n ? wilson(late, n) : [null, null];
  // sorted once (#1472): metrics' quantile re-sorted a copy for each of the four figures,
  // and a lane at 10,000 shipments carries thousands of legs. Same interpolation.
  transit.sort((a, b) => a - b);
  costs.sort((a, b) => a - b);
  const q = (s: number[], p: number) => {
    if (!s.length) return null;
    const i = (s.length - 1) * p;
    const at = Math.floor(i);
    return s[at] + (s[Math.min(at + 1, s.length - 1)] - s[at]) * (i - at);
  };
  const stats: Omit<OptionStats, 'option' | 'co2Kg'> = {
    legs: n,
    transitP50: q(transit, 0.5),
    transitP10: q(transit, 0.1),
    transitP90: q(transit, 0.9),
    lateShare: n ? late / n : null,
    lateLo: lo,
    lateHi: hi,
    daysWhenLate: late ? days / late : null,
    costInr: q(costs, 0.5),
    priced: costs.length,
  };
  cache?.set(key, { stats, carrier });
  return { option: o, ...stats, co2Kg: carrier && weightKg > 0 ? quoteCo2(carrier, o.mode, o.from, o.to, weightKg).kg : null };
}

export interface Monthly {
  costInr: number | null; // contract cost, measured
  lateShipments: number | null;
  lateLo: number | null;
  lateHi: number | null;
  lateInr: number | null; // estimate
  co2Kg: number | null; // estimate
}
export interface Change {
  base: OptionStats;
  alt: OptionStats;
  volume: number;
  share: number;
  before: Monthly;
  after: Monthly;
  /** what stops a figure from being worked out, in words */
  missing: string[];
}
const mix = (a: number | null, b: number | null, wa: number, wb: number) => (wb === 0 ? (a == null ? null : a * wa) : wa === 0 ? (b == null ? null : b * wb) : a == null || b == null ? null : a * wa + b * wb);
function monthly(base: OptionStats, alt: OptionStats, volume: number, share: number, lateCostPerDay: number): Monthly {
  const wa = volume * (1 - share);
  const wb = volume * share;
  const lateDays = (x: OptionStats) => (x.lateShare == null ? null : x.lateShare * (x.daysWhenLate ?? 0));
  const lateN = mix(base.lateShare, alt.lateShare, wa, wb);
  const ld = mix(lateDays(base), lateDays(alt), wa, wb);
  return {
    costInr: mix(base.costInr, alt.costInr, wa, wb),
    lateShipments: lateN,
    lateLo: mix(base.lateLo, alt.lateLo, wa, wb),
    lateHi: mix(base.lateHi, alt.lateHi, wa, wb),
    lateInr: ld == null ? null : ld * lateCostPerDay,
    co2Kg: mix(base.co2Kg, alt.co2Kg, wa, wb),
  };
}
/** Move `share` of `volume` shipments a month from the base option to the alternative. */
export function compareChange(base: OptionStats, alt: OptionStats, volume: number, share: number, lateCostPerDay: number): Change {
  const s = sameOption(base.option, alt.option) ? 0 : Math.max(0, Math.min(1, share));
  const missing: string[] = [];
  if (!base.legs) missing.push('The current option has no delivered legs in the window.');
  if (s > 0 && !alt.legs) missing.push('The alternative has no delivered legs in the window, so nothing is guessed for it.');
  if (base.legs && base.costInr == null) missing.push('No rate card prices the current option, so contract cost is not known.');
  if (s > 0 && alt.legs && alt.costInr == null) missing.push('No rate card prices the alternative, so its cost is not known.');
  return { base, alt, volume, share: s, before: monthly(base, alt, volume, 0, lateCostPerDay), after: monthly(base, alt, volume, s, lateCostPerDay), missing };
}
