// Rate card terms the recovery detectors read (#567): a carrier's guaranteed service and volume tiers. Kept apart from
// findings.ts so the rate card editor and the publish check can use them without loading the detectors.

// ---------- contract terms the detectors read (optional fields on a rate card) ----------
/** A carrier's guaranteed service: a credit of `creditPct` of the base freight when its own delay passes `lateH`. */
export interface ServiceCredit {
  lateH: number;
  creditPct: number;
}
/** Volume tiers: once the month's shipments on the card's lane reach `from`, the base freight is `discountPct` lower. */
export interface VolumeTiers {
  unit: 'shipments';
  period: 'month';
  tiers: { from: number; discountPct: number }[];
}
export function recoveryTermsErrors(c: { serviceCredit?: ServiceCredit; volumeTiers?: VolumeTiers }): string[] {
  const e: string[] = [];
  const s = c.serviceCredit;
  if (s && !(s.lateH >= 1 && s.lateH <= 24 * 30 && s.creditPct > 0 && s.creditPct <= 100)) e.push('A service guarantee needs the hours late (1 to 720) and a credit from above 0 to 100%.');
  const v = c.volumeTiers;
  if (v && (!Array.isArray(v.tiers) || !v.tiers.length || v.tiers.some((t) => !(t.from >= 1 && Number.isInteger(t.from) && t.discountPct > 0 && t.discountPct < 100))))
    e.push('Each volume tier needs a whole number of shipments from 1 and a discount between 0 and 100%.');
  return e;
}
