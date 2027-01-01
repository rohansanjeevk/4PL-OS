// Light seam (#2123): duty-table types and the sandbox sample table, read by sources.ts on the first screen.
// The landed-cost projection in landed.ts re-exports these for its own screens and tests.

export interface DutyRate {
  bcd: number; // basic customs duty, fraction of the assessable value
  sws: number; // social welfare surcharge, fraction of the basic duty
  igst: number; // fraction
  label: string; // what the rate covers
  /** from an imported tariff (#460): the level the code was found at, the code whose rate is used, the tariff's own date */
  level?: 8 | 6 | 4 | 2;
  code?: string;
  asOf?: number;
  /** a caveat on the rate, e.g. lines under a heading differ and the highest is used */
  note?: string;
  /** an exemption notification the shipment claims, and the rate without it */
  exemption?: { id: string; notification: string; slNo?: string; normal: { bcd: number; sws: number; igst: number } };
}
export interface DutyTable {
  id: string;
  label: string;
  simulated: boolean;
  /** the date of the schedule the rates come from, when the table has one (an imported tariff, #460) */
  asOf?: number;
  /** the rate for an HS code imported into a country; null when the table has none. `claim` names the exemptions the
   *  shipment claims (#460); a table without exemptions ignores it */
  rate(hs: string, intoCountry: string, claim?: { ids: string[]; at: number }): DutyRate | null;
  /** exemption notifications on file that cover a code at a time, for the shipment to claim */
  exemptions?(hs: string, intoCountry: string, at: number): { id: string; notification: string; slNo?: string; bcd: number; igst?: number; swsApplies?: boolean; condition?: string }[];
  /** a lower basic duty under a trade agreement for goods originating in a country, when one applies */
  preferential?(hs: string, intoCountry: string, originCountry: string): { agreement: string; bcd: number } | null;
}
const CHAPTER: Record<string, [number, number, string]> = {
  '29': [0.075, 0.18, 'Organic chemicals'],
  '30': [0.1, 0.12, 'Pharmaceutical products'],
  '39': [0.1, 0.18, 'Plastics'],
  '40': [0.1, 0.18, 'Rubber'],
  '48': [0.1, 0.12, 'Paper and paperboard'],
  '61': [0.2, 0.12, 'Knitted apparel'],
  '62': [0.2, 0.12, 'Woven apparel'],
  '72': [0.075, 0.18, 'Iron and steel'],
  '73': [0.1, 0.18, 'Articles of iron or steel'],
  '84': [0.075, 0.18, 'Machinery'],
  '85': [0.1, 0.18, 'Electrical machinery'],
  '87': [0.15, 0.28, 'Vehicles and parts'],
  '90': [0.075, 0.18, 'Instruments'],
};
const SAMPLE_AGREEMENTS: Record<string, string> = { AE: 'India–UAE CEPA (sample rate)', SG: 'India–Singapore CECA (sample rate)' };
/** Sample rates by HS chapter for imports into India, for the sandbox only: not the customs tariff. */
export const sampleDutyTable: DutyTable = {
  id: 'sample-in',
  label: 'Sample duty rates by HS chapter (not the tariff)',
  simulated: true,
  rate(hs, into) {
    if (into !== 'IN') return null;
    const c = CHAPTER[hs.replace(/\D/g, '').slice(0, 2)];
    return c ? { bcd: c[0], sws: 0.1, igst: c[1], label: `Chapter ${hs.slice(0, 2)}, ${c[2]}` } : null;
  },
  // sample agreements only: half the basic duty from the UAE and Singapore, nothing else
  preferential(hs, into, origin) {
    const r = this.rate(hs, into);
    const ag = SAMPLE_AGREEMENTS[origin];
    return r && ag ? { agreement: ag, bcd: r.bcd / 2 } : null;
  },
};
