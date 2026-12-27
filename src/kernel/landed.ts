// Landed cost and duties (#103): what an import costs by the time it reaches the client, part by part.
//
//   goods          the declared value on the commercial invoice (or bill of entry), from the documents read
//   freight        the contract cost of the legs (rate cards, as freight audit prices them): measured.
//                  International legs make up the assessable value; legs inside the country of import do not
//   insurance      1.125% of the goods value, the figure Indian customs uses when insurance is not declared:
//                  an assumption
//   duties, taxes  for imports into India: basic customs duty on the assessable value (goods + international
//                  freight + insurance), the social welfare surcharge at 10% of that duty, and IGST on the
//                  assessable value plus both. Rates come from a duty table behind a seam (`dutyTable` in
//                  sources.ts): the customs tariff the team imported (tariff.ts, #460), looked up at eight digits
//                  with the level used and the tariff's date, exemptions applied only when claimed; else the
//                  built-in table of SAMPLE rates by HS chapter for the sandbox, not the tariff. In the live
//                  workspace no duty is estimated from the sample (rule 7)
//
// Where a shipment carries several HS codes and the documents do not split the value, the highest rate is
// used and the screen says so. Measured and estimated parts are shown side by side, never added into one
// figure (rule 10); the duties and taxes are an estimate and are totalled only among themselves.
import * as clock from './clock';
import type { ShipmentState } from './types';
import type { Doc } from './docs';
import { parseValue } from './docs';
import { hasUnresolvedHs } from './docEvidence';
import { conv } from './audit';
import { LOC } from './ref';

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
export const INSURANCE_SHARE = 0.01125;
/** The Indian duty formula on an assessable value: basic duty, the surcharge on it, IGST on all three. */
export function dutyOn(assessableInr: number, rate: Pick<DutyRate, 'bcd' | 'sws' | 'igst'>) {
  const bcdInr = assessableInr * rate.bcd;
  const swsInr = bcdInr * rate.sws;
  const igstInr = (assessableInr + bcdInr + swsInr) * rate.igst;
  return { bcdInr, swsInr, igstInr, totalInr: bcdInr + swsInr + igstInr };
}

export interface Landed {
  importInto: string | null; // country code, when the shipment is an import into it
  goods: { ccy: string; amount: number; inr: number; doc: string } | null;
  freightIntlInr: number | null; // measured, contract
  freightDomesticInr: number | null;
  legsPriced: number;
  legs: number;
  insuranceInr: number | null; // assumption
  hs: string[];
  rate: (DutyRate & { hs: string }) | null;
  assessableInr: number | null;
  bcdInr: number | null;
  swsInr: number | null;
  igstInr: number | null;
  dutiesInr: number | null; // estimate: the three above
  notes: string[];
}
const country = (loc: string) => LOC[loc]?.country ?? '';

/** Landed cost of one shipment from its documents and contract freight. `legCostInr` is null for a leg no rate card prices. */
export function landedCost(s: ShipmentState, docs: Doc[], legCostInr: (seq: number) => number | null, table: DutyTable, opts: { live: boolean; claims?: string[]; at?: number }): Landed {
  const notes: string[] = [];
  const into = country(s.plan.destination);
  const importInto = into && country(s.plan.origin) !== into ? into : null;
  // A person who chose a replacement excluded the original document from duty inputs, including its value.
  const dutyDocs = docs.filter((d) => !d.hsReview);
  if (dutyDocs.length !== docs.length) notes.push('A reviewed document is excluded from landed-cost inputs; the original remains on record.');
  const valued = dutyDocs.find((d) => d.kind === 'INVOICE' && d.fields.value) ?? dutyDocs.find((d) => d.kind === 'BOE' && d.fields.value) ?? dutyDocs.find((d) => d.fields.value);
  const pv = valued?.fields.value ? parseValue(valued.fields.value.value) : null;
  const goods = pv && valued ? { ccy: pv.ccy, amount: pv.amount, inr: conv(pv.amount, pv.ccy, 'INR'), doc: valued.name } : null;
  if (!goods) notes.push('No declared value has been read from the documents: attach the commercial invoice.');
  let intl = 0,
    dom = 0,
    priced = 0;
  for (const l of s.legs) {
    const c = legCostInr(l.seq);
    if (c == null) continue;
    priced++;
    if (importInto && country(l.from) === importInto && country(l.to) === importInto) dom += c;
    else intl += c;
  }
  const allPriced = priced === s.legs.length;
  if (!allPriced) notes.push(`${s.legs.length - priced} of ${s.legs.length} legs have no rate card, so freight is incomplete.`);
  const freightIntlInr = priced ? intl : null;
  const freightDomesticInr = priced ? dom : null;
  const insuranceInr = goods ? goods.inr * INSURANCE_SHARE : null;
  const hs = [...new Set(dutyDocs.flatMap((d) => (d.fields.hsCodes?.value ?? '').split(/[,\s]+/).filter(Boolean)))].sort();
  let rate: Landed['rate'] = null;
  if (importInto) {
    if (opts.live && table.simulated) notes.push('No duty table is connected for live shipments, so duties are not estimated.');
    else if (hasUnresolvedHs(docs)) notes.push('A document has HS codes that need review, so duties are not estimated from a partial list.');
    else if (!hs.length) notes.push('No HS code has been read from the documents, so duties are not estimated.');
    else {
      const claim = opts.claims?.length ? { ids: opts.claims, at: opts.at ?? clock.now() } : undefined;
      const rs = hs.map((h) => ({ hs: h, r: table.rate(h, importInto, claim) })).filter((x) => x.r) as { hs: string; r: DutyRate }[];
      if (!rs.length) notes.push(`The duty table has no rate for HS ${hs.join(', ')} into ${LOC[s.plan.destination]?.country ?? importInto}${importInto !== 'IN' ? ' (the built-in sample covers imports into India only)' : ''}.`);
      else {
        const top = rs.sort((a, b) => b.r.bcd + b.r.igst - (a.r.bcd + a.r.igst))[0];
        rate = { ...top.r, hs: top.hs };
        if (hs.length > 1) notes.push(`Several HS codes and no split of the value: the highest rate (HS ${top.hs}) is used for all of it.`);
        if (top.r.level != null && top.r.level < 8) notes.push(`HS ${top.hs} is not in the tariff at eight digits: the rate at ${top.r.level === 2 ? 'the chapter' : `${top.r.level} digits`} is used.`);
        if (top.r.note) notes.push(top.r.note);
        const miss = hs.filter((h) => !rs.some((x) => x.hs === h));
        if (miss.length) notes.push(`The duty table has no rate for HS ${miss.join(', ')}; the rate shown is for the other codes.`);
      }
    }
  } else notes.push('Not an import into a country with a duty table, so duties are not estimated.');
  // assessable value: goods + international freight + insurance (CIF). Freight is needed in full.
  const assessableInr = goods && insuranceInr != null && allPriced ? goods.inr + intl + insuranceInr : null;
  if (goods && !allPriced && rate) notes.push('The assessable value needs the international freight, so duties wait for every leg to be priced.');
  const d = rate && assessableInr != null ? dutyOn(assessableInr, rate) : null;
  const bcdInr = d?.bcdInr ?? null;
  const swsInr = d?.swsInr ?? null;
  const igstInr = d?.igstInr ?? null;
  return {
    importInto,
    goods,
    freightIntlInr,
    freightDomesticInr,
    legsPriced: priced,
    legs: s.legs.length,
    insuranceInr,
    hs,
    rate,
    assessableInr,
    bcdInr,
    swsInr,
    igstInr,
    dutiesInr: bcdInr != null && swsInr != null && igstInr != null ? bcdInr + swsInr + igstInr : null,
    notes,
  };
}

