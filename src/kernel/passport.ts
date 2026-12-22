// Battery passport preparation file (#1037): what a logistics provider's own records can add to an EU battery passport,
// and every data point it cannot supply, listed as missing. It is not a registered passport and makes no claim of
// compliance. Built on the item custody record (custody.ts), so it carries only what that client copy allows.
//
// The rule that matters here: a data point is never filled in. Our SKU is not the maker's model number, and a truck's
// temperature is not the battery's operating history, so ours sits beside the data point as supporting evidence.
import { canon, sha256 } from './chain';
import type { CustodyBundle } from './custody';
import { H } from './ids';
import { passportCode } from './passportlink';
import type { ShipmentState } from './types';

export const PASSPORT_LABEL = 'Preparation file, not a registered passport';
/** Practice items that are batteries. A product class is never inferred from a SKU, so a live item is never one. */
export const PRACTICE_BATTERIES: Record<string, string> = { 'VEL-BAT-EV60': 'Practice electric vehicle battery packs' };

export const PASSPORT_READ_ON = '2026-12-22';
export const PASSPORT_SOURCES = [
  { title: 'Regulation (EU) 2023/1542, Articles 77 and 78 and Annexes VI and XIII, consolidated text of 13 August 2026', url: 'https://eur-lex.europa.eu/eli/reg/2023/1542/2026-08-13/eng', readOn: PASSPORT_READ_ON },
  { title: 'European Commission, battery passport data points by category, version 3.2 of 19 October 2026', url: 'https://single-market-economy.ec.europa.eu/document/download/cd1e5e6c-4a4a-4b99-995a-49eb6916187e_en', readOn: PASSPORT_READ_ON },
  { title: 'European Commission, digital product passport for batteries: timeline and latest updates', url: 'https://single-market-economy.ec.europa.eu/batteries_en', readOn: PASSPORT_READ_ON },
  { title: 'European Commission, questions and answers on the battery passport', url: 'https://single-market-economy.ec.europa.eu/single-market/digital-product-passport/eu-digital-product-passport-faq-batteries_en', readOn: PASSPORT_READ_ON },
] as const;
export const PASSPORT_RULES = {
  mandatoryFrom: '2027-02-18',
  scope: 'Electric vehicle batteries, light means of transport batteries, and industrial batteries above 2 kWh placed on the EU market or put into service from 18 February 2027.',
  responsible: 'The business that places the battery on the EU market keeps the passport. It may authorise another business in writing to act for it.',
  edition: 'The Commission lists a newer edition of the data point document, of 18 December 2026, which we have not read. By its summary it adds an optional point 72 for voluntary data and clarifies points 13, 15, 57, 58, 61 to 66 and 68 to 71. Check it before relying on this list.',
} as const;

export type BatteryCategory = 'ev' | 'lmt' | 'industrial';
export const CATEGORY_LABEL: Record<BatteryCategory, string> = { ev: 'Electric vehicle', lmt: 'Light means of transport', industrial: 'Industrial above 2 kWh' };
/** R required, O optional, C only in some cases, U once the battery is in use, N the guidance says not to fill it in, X not asked for this category */
type Need = 'R' | 'O' | 'C' | 'U' | 'N' | 'X';
export const NEED_LABEL: Record<Need, string> = { R: 'Required', O: 'Optional', C: 'In some cases', U: 'From first use', N: 'Not to be filled in', X: 'Not asked for this category' };
type Holder = 'maker' | 'operator' | 'battery';
export const HOLDER_LABEL: Record<Holder, string> = {
  maker: 'Manufacturer',
  operator: 'Business placing it on the EU market',
  battery: 'The battery’s own records in use',
};
export interface DataPoint {
  n: number;
  name: string;
  legal: string;
  access: 'public' | 'restricted';
  from: Holder;
  need: Record<BatteryCategory, Need>;
}
/** Numbered as in the Commission's document; names in our words. Needs are EV, light means of transport, industrial. */
const point = (n: number, name: string, legal: string, needs: string, from: Holder = 'maker'): DataPoint => ({
  n, name, legal, from, access: n <= 45 ? 'public' : 'restricted', need: { ev: needs[0] as Need, lmt: needs[1] as Need, industrial: needs[2] as Need },
});
export const DATA_POINTS: DataPoint[] = [
  point(1, 'Unique identifier', 'Article 77(3)', 'RRR', 'operator'),
  point(2, 'Who is responsible for the passport', 'Article 77(4)', 'RRR', 'operator'),
  point(3, 'Manufacturer’s name or trade mark', 'Annex VI A(1)', 'RRR'),
  point(4, 'Manufacturer’s postal address', 'Annex VI A(1)', 'RRR'),
  point(5, 'Manufacturer’s web or email address', 'Annex VI A(1)', 'OOO'),
  point(6, 'Battery category', 'Annex VI A(2)', 'RRR'),
  point(7, 'Model and batch, serial or product number', 'Annex VI A(2)', 'RRR'),
  point(8, 'Place of manufacture', 'Annex VI A(3)', 'RRR'),
  point(9, 'Date of manufacture', 'Annex VI A(4)', 'RRR'),
  point(10, 'Battery weight', 'Annex VI A(5)', 'RRR'),
  point(11, 'Capacity', 'Annex VI A(6)', 'RRR'),
  point(12, 'Chemistry', 'Annex VI A(7)', 'RRR'),
  point(13, 'Hazardous substances other than mercury, cadmium or lead', 'Annex VI A(8)', 'RRR'),
  point(14, 'Extinguishing agent to use', 'Annex VI A(9)', 'RRR'),
  point(15, 'Critical raw materials above 0.1% by weight', 'Annex VI A(10)', 'RRR'),
  point(16, 'Material composition', 'Annex XIII 1(b)', 'NNN'),
  point(17, 'Carbon footprint declaration', 'Annex XIII 1(c)', 'NNN'),
  point(18, 'Carbon footprint label', 'Annex XIII 1(c)', 'NNN'),
  point(19, 'Responsible sourcing', 'Annex XIII 1(d)', 'NNN'),
  point(20, 'Recovered cobalt share', 'Annex XIII 1(e)', 'NNN'),
  point(21, 'Recovered lithium share', 'Annex XIII 1(e)', 'NNN'),
  point(22, 'Recovered nickel share', 'Annex XIII 1(e)', 'NNN'),
  point(23, 'Recovered lead share', 'Annex XIII 1(e)', 'NNN'),
  point(24, 'Renewable content share', 'Annex XIII 1(f)', 'RRR'),
  point(25, 'Rated capacity of the model', 'Annex XIII 1(g)', 'NNN'),
  point(26, 'Minimum voltage', 'Annex XIII 1(h)', 'RRR'),
  point(27, 'Nominal voltage', 'Annex XIII 1(h)', 'RRR'),
  point(28, 'Maximum voltage', 'Annex XIII 1(h)', 'RRR'),
  point(29, 'Original power capability', 'Annex XIII 1(i)', 'RRR'),
  point(30, 'Power limits', 'Annex XIII 1(i)', 'RRR'),
  point(31, 'Expected lifetime in cycles', 'Annex XIII 1(j)', 'RRC'),
  point(32, 'Reference test for the cycle lifetime', 'Annex XIII 1(j)', 'RRC'),
  point(33, 'Capacity at which the battery counts as exhausted', 'Annex XIII 1(k)', 'RXX'),
  point(34, 'Temperature range it withstands when not in use', 'Annex XIII 1(l)', 'RRR'),
  point(35, 'Commercial warranty period', 'Annex XIII 1(m)', 'CCC'),
  point(36, 'Round-trip energy efficiency when new', 'Annex XIII 1(n)', 'RRC'),
  point(37, 'Round-trip energy efficiency at half its cycle life', 'Annex XIII 1(n)', 'RRC'),
  point(38, 'Internal cell and pack resistance', 'Annex XIII 1(o)', 'RRR'),
  point(39, 'Charging rate in the cycle-life test', 'Annex XIII 1(p)', 'RRC'),
  point(40, 'Discharging rate in the cycle-life test', 'Annex XIII 1(p)', 'OOO'),
  point(41, 'Separate collection marking', 'Annex XIII 1(q)', 'RRR'),
  point(42, 'Cadmium or lead symbol', 'Annex XIII 1(q)', 'CCC'),
  point(43, 'EU declaration of conformity', 'Annex XIII 1(r)', 'RRR'),
  point(44, 'Waste prevention and management information', 'Annex XIII 1(s)', 'RRR'),
  point(45, 'Instructions for use', 'Commission data point document', 'NNN'),
  point(46, 'Cathode, anode and electrolyte materials', 'Annex XIII 2(a)', 'RRR'),
  point(47, 'Spare part numbers and where to get them', 'Annex XIII 2(b)', 'RRR'),
  point(48, 'Dismantling information', 'Annex XIII 2(c)', 'RRR'),
  point(49, 'Safety measures', 'Annex XIII 2(d)', 'RRR'),
  point(50, 'Test report results', 'Annex XIII 3', 'RRR'),
  point(51, 'Rated capacity of this battery', 'Annex XIII 4(a)', 'RRC'),
  point(52, 'Capacity fade', 'Annex XIII 4(a)', 'RRC'),
  point(53, 'Power', 'Annex XIII 4(a)', 'RRC'),
  point(54, 'Power fade', 'Annex XIII 4(a)', 'RRC'),
  point(55, 'Internal resistance', 'Annex XIII 4(a)', 'RRC'),
  point(56, 'Rise in internal resistance', 'Annex XIII 4(a)', 'RRC'),
  point(57, 'Energy round-trip efficiency', 'Annex XIII 4(a)', 'CCC'),
  point(58, 'Fade in energy round-trip efficiency', 'Annex XIII 4(a)', 'CCC'),
  point(59, 'Expected lifetime of this battery in cycles', 'Annex XIII 4(a)', 'RRC'),
  point(60, 'Expected lifetime of this battery in years', 'Annex XIII 4(a)', 'RRC'),
  point(61, 'State of certified energy', 'Annex XIII 4(b)', 'RNN', 'battery'),
  point(62, 'Remaining capacity', 'Annex XIII 4(b)', 'NRC', 'battery'),
  point(63, 'Remaining power capability', 'Annex XIII 4(b)', 'NRC', 'battery'),
  point(64, 'Remaining round-trip efficiency', 'Annex XIII 4(b)', 'NRC', 'battery'),
  point(65, 'Change in self-discharge rate', 'Annex XIII 4(b)', 'NRC', 'battery'),
  point(66, 'Ohmic resistance', 'Annex XIII 4(b)', 'NRC', 'battery'),
  point(67, 'Battery status, such as original or repurposed', 'Annex XIII 4(c)', 'RRR', 'operator'),
  point(68, 'Charging and discharging cycles so far', 'Annex XIII 4(d)', 'UUU', 'battery'),
  point(69, 'Negative events, such as accidents', 'Annex XIII 4(d)', 'UUU', 'battery'),
  point(70, 'Operating conditions, including temperature', 'Annex XIII 4(d)', 'UUU', 'battery'),
  point(71, 'State of charge over time', 'Annex XIII 4(d)', 'UUU', 'battery'),
];

/** An assumption of ours, not a rule from the EU: a longer wait between two holders is listed as a gap. */
export const HANDOVER_WAIT_H = 4;
export interface ChainGap {
  kind: 'no-holder' | 'no-start' | 'no-end' | 'no-proof' | 'wait' | 'overlap' | 'place';
  /** the leg it is on, or the leg it follows */
  leg: number;
  text: string;
  hours?: number;
}

type Leg = CustodyBundle['client']['record']['legs'][number];
/** Gaps in who held the goods. A step that is not due yet is not a gap. */
export function chainGaps(legs: Leg[], s: Pick<ShipmentState, 'legs'>, asOf: number): ChainGap[] {
  const out: ChainGap[] = [];
  legs.forEach((l, i) => {
    const plan = s.legs.find((x) => x.seq === l.sequence)?.milestones.filter((m) => m.code !== 'BOOKED') ?? [];
    const later = legs.slice(i + 1).some((x) => x.from != null);
    const due = (at?: number) => later || (at != null && at <= asOf);
    const add = (kind: ChainGap['kind'], text: string, hours?: number) => out.push({ kind, leg: l.sequence, text, ...(hours == null ? {} : { hours }) });
    if (!l.assignedCarrier) add('no-holder', `Leg ${l.sequence}: no holder recorded`);
    if (l.from == null && (l.until != null || due(plan[0]?.plannedAt))) add('no-start', `Leg ${l.sequence}: no recorded time of taking the goods`);
    if (l.until == null && due(plan[plan.length - 1]?.plannedAt)) add('no-end', `Leg ${l.sequence}: no recorded time of handing the goods on`);
    if (!l.handovers.length && (l.until != null || due(plan[plan.length - 1]?.plannedAt))) add('no-proof', `Leg ${l.sequence}: no proof of hand-over`);
    const next = legs[i + 1];
    if (!next) return;
    if (l.destination !== next.origin) add('place', `Leg ${l.sequence} ends at a different place from where leg ${next.sequence} starts`);
    if (l.until == null || next.from == null) return;
    const hours = (next.from - l.until) / H;
    if (hours > HANDOVER_WAIT_H) add('wait', `Between legs ${l.sequence} and ${next.sequence}: ${hours.toFixed(1)} hours with no holder recorded`, hours);
    if (hours < 0) add('overlap', `Legs ${l.sequence} and ${next.sequence} overlap by ${(-hours).toFixed(1)} hours, so two holders are recorded at once`, -hours);
  });
  return out;
}

/** The preparation file for one line, from its custody record. Practice only: refuses outside the sandbox. */
export async function passportOf(s: ShipmentState, custody: CustodyBundle['client'], sandbox: boolean) {
  const r = custody.record;
  const sku = r.item.sku;
  if (!sandbox) throw new Error('Passport preparation files are for practice in the sandbox only.');
  if (!sku || !Object.hasOwn(PRACTICE_BATTERIES, sku)) throw new Error('This line is not recorded as a battery.');
  const samples = r.legs.flatMap((l) => l.samples.map((x) => ({ ...x, leg: l.sequence })));
  const temps = samples.flatMap((x) => (x.tempC == null ? [] : [x.tempC]));
  const outside = samples.filter((x) => x.temperature === 'outside' || x.shock === 'outside');
  const knocks = outside.filter((x) => x.shock === 'outside').length;
  const minC = temps.length ? temps.reduce((a, b) => Math.min(a, b)) : null;
  const maxC = temps.length ? temps.reduce((a, b) => Math.max(a, b)) : null;
  const evidence: Record<number, string | undefined> = {
    7: `Our item code ${sku}. It is not the maker’s model or serial number.`,
    ...(knocks ? { 69: `${knocks} shock ${knocks === 1 ? 'reading' : 'readings'} above the shipment’s limit in transport.` } : {}),
    ...(minC != null ? { 70: `${minC} to ${maxC} °C recorded in transport, before the battery is in use.` } : {}),
  };
  const file = {
    kind: '4pl-os/battery-passport-preparation',
    version: 1,
    label: PASSPORT_LABEL,
    simulated: r.simulated,
    asOf: r.asOf,
    reference: passportCode({ shipmentId: s.id, line: r.item.line }),
    referenceNote: 'Our own reference. It is not the unique identifier the regulation asks for and is not in the EU registry.',
    rules: { ...PASSPORT_RULES, sources: PASSPORT_SOURCES },
    item: { ...r.item, description: PRACTICE_BATTERIES[sku], shipmentReference: r.shipmentReference },
    custodyRecordDigest: custody.digest,
    history: { status: r.history.status, sealedAt: r.history.sealedAt, linksSealed: r.history.covered, linksUnsealed: r.history.unsealed },
    holders: r.legs.map((l) => ({
      leg: l.sequence, mode: l.mode, holder: l.assignedCarrier, origin: l.origin, destination: l.destination, from: l.from, until: l.until,
      steps: l.milestones, handovers: l.handovers, co2eKg: l.co2eKg, factorMethod: l.factorMethod,
    })),
    holdersNote: 'The holder is the carrier assigned to the leg. An assignment and a milestone do not prove physical transfer.',
    gaps: chainGaps(r.legs, s, r.asOf),
    gapsNote: `A wait between holders above ${HANDOVER_WAIT_H} hours is listed as a gap. That limit is our assumption, not an EU rule.`,
    conditions: {
      limits: r.limits, temperatureReadings: temps.length, minC, maxC, shockReadings: samples.filter((x) => x.shockG != null).length,
      outside: outside.map((x) => ({ leg: x.leg, at: x.at, tempC: x.tempC, temperature: x.temperature, shockG: x.shockG, shock: x.shock, link: x.link })),
    },
    emissionsNote: r.method + ' This is not the carbon footprint declaration, which its manufacturer makes.',
    // every data point is missing: nothing here is ever filled in from our records
    missing: DATA_POINTS.map((p) => ({ ...p, value: null, evidence: evidence[p.n] ?? null })),
  };
  return { file, digest: await sha256(canon(file)) };
}
export type PassportFile = Awaited<ReturnType<typeof passportOf>>;
/** The data points a category's passport is asked for, or will be: those the guidance leaves out are dropped. */
export const askedFor = (points: PassportFile['file']['missing'], c: BatteryCategory) => points.filter((p) => p.need[c] !== 'N' && p.need[c] !== 'X');
