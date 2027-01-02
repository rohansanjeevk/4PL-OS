import { measure, describe, type Schedule, type Terms } from './freetime';
// Freight audit & pay: rate cards, FX, invoices, three-way match (invoice vs contract vs events),
// disputes, approvals, accruals. All of it projected from the same event log.
import type { KernelEvent, Mode, ShipmentState } from './types';
import { LOC, PARTY, PARTIES, canonicalRef } from './ref';
import { D, H, hash, rng } from './ids';
import { fxRate, quote, type Ccy, type Equipment, type LoadState } from './orders';
import { PROFILES, distanceKm, eligibleParties } from './sim';
import { sizeOnCard } from './cardsize';
import { buildIndex } from './intakeindex';
import { allowedText, extrasFor, fuelLine, projectDiesel, type DieselPrice, type ExtraCharge, type FuelClause, type Gate } from './surcharges';
import type { FamilyId } from './eventfamily';
import { NO_MERGES, mergedIds, type MergedIds } from './mergedids';
import { foldCards } from './mergedcards';
import { exactMoney, numberFormat, rateMoney } from './intl';

// ---------- types ----------
export type ChargeCode = 'BASE' | 'FUEL' | 'THC' | 'DO' | 'DOC' | 'DEMURRAGE' | 'STORAGE' | 'DETENTION' | 'TAX' | 'OTHER' | 'LOADING' | 'UNLOADING' | 'STOP' | 'TOLL' | 'ETS' | 'FUELEU';
export const CHARGE_LABEL: Record<ChargeCode, string> = {
  BASE: 'Base freight',
  FUEL: 'Fuel / bunker surcharge',
  THC: 'Terminal handling',
  DO: 'Delivery order fee',
  DOC: 'Documentation fee',
  DEMURRAGE: 'Demurrage (port storage)',
  STORAGE: 'Airport storage',
  DETENTION: 'Detention',
  TAX: 'GST / tax',
  OTHER: 'Other charge',
  // road extras (#387)
  LOADING: 'Loading',
  UNLOADING: 'Unloading',
  STOP: 'Extra delivery stop',
  TOLL: 'Toll',
  // EU carbon surcharges on ocean freight (#1034, eucarbon.ts)
  ETS: 'EU ETS surcharge',
  FUELEU: 'FuelEU Maritime surcharge',
};

export interface RateCharge {
  code: ChargeCode;
  amount: number;
  ccy: Ccy;
  per: 'shipment' | 'container' | 'kg';
}
export interface RateCard {
  id: string;
  version: number;
  partyId: string;
  from: string;
  to: string;
  mode: Mode;
  ccy: Ccy;
  basis: 'container' | 'kg' | 'trip' | 'pallet-day';
  base: Record<string, number>; // equipment type -> amount per unit; '*' for any
  charges: RateCharge[];
  containerTerms?: Schedule[];
  demurrage?: { freeDays: number; perDay: number; ccy: Ccy };
  /** container held outside the terminal: free days from gate-out to empty return, then a daily charge */
  detention?: { freeDays: number; perDay: number; ccy: Ccy };
  storage?: { freeHours: number; perKgDay: number; ccy: Ccy };
  validFrom: number;
  validTo: number;
  /** the document the card was read from, when it came from the contract reader */
  source?: string;
  /** the client these prices were agreed for (#1499): only that client's loads and shipments use them; every client's when absent */
  clientId?: string;
  /** fuel surcharge by the diesel price (#387); replaces a flat fuel charge (surcharges.ts) */
  fuel?: FuelClause;
  /** the extra charges the contract allows (#387) */
  extras?: ExtraCharge[];
  /** the exact passages the contract reader tied to each charge (#415), only those found in the document; for dispute packs */
  passages?: { code: ChargeCode; text: string }[];
  /** the carrier's guaranteed service: a credit when its own delay passes the hours (#567, findings.ts) */
  serviceCredit?: import('./recoveryterms').ServiceCredit;
  /** volume tiers on the base freight by shipments a month on the lane (#567, findings.ts) */
  volumeTiers?: import('./recoveryterms').VolumeTiers;
}
export interface InvoiceLine {
  n: number;
  code: ChargeCode;
  description: string;
  ref: string;
  amount: number;
}
export interface Invoice {
  id: string;
  partyId: string;
  number: string;
  date: number;
  ccy: Ccy;
  lines: InvoiceLine[];
  total: number;
  docRef?: string;
}

export type AuditEvent =
  | { type: 'RATECARD_PUBLISHED'; card: RateCard }
  | { type: 'FX_RATE_SET'; ccy: Ccy; rate: number; date: number }
  | { type: 'INVOICE_RECEIVED'; invoice: Invoice }
  | { type: 'INVOICE_LINE_OVERRIDE'; invoiceId: string; line: number; reason: string }
  | { type: 'INVOICE_APPROVED'; invoiceId: string; amount: number; note?: string }
  | ({ type: 'INVOICE_DISPUTED'; invoiceId: string; lines: number[]; amount: number; note: string } & Partial<import('./dispute').DisputeRecord>)
  /** `ref` is the credit note's number, when the person had it (#1605) */
  | { type: 'DISPUTE_SETTLED'; invoiceId: string; credit: number; note?: string; ref?: string }
  | { type: 'INVOICE_EXPORTED'; invoiceIds: string[]; batch: string }
  /** how far a billed line may sit from the contract, per charge (#1219); admin only. The whole set each time */
  | { type: 'AUDIT_TOLERANCE_SET'; tolerances: Tolerances };

/** Security-pack family of each AuditEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const AUDIT_EVENT_FAMILY: Record<AuditEvent['type'], FamilyId> = {
  RATECARD_PUBLISHED: 'audit',
  FX_RATE_SET: 'audit',
  INVOICE_RECEIVED: 'audit',
  INVOICE_LINE_OVERRIDE: 'audit',
  INVOICE_APPROVED: 'audit',
  INVOICE_DISPUTED: 'audit',
  DISPUTE_SETTLED: 'audit',
  INVOICE_EXPORTED: 'audit',
  AUDIT_TOLERANCE_SET: 'audit',
};

type Ev<T extends AuditEvent['type']> = Extract<KernelEvent, { type: T }>;

// ---------- money helpers ----------
export const conv = (v: number, from: Ccy, to: Ccy) => (from === to ? v : (v * fxRate(from)) / fxRate(to));
export const money = (v: number, c: Ccy) => numberFormat(c === 'INR' ? 'en-IN' : 'en-GB', { style: 'currency', currency: c, maximumFractionDigits: c === 'INR' ? 0 : 2 }).format(v);

/** Rounding allowed between two amounts that should be the same. */
export const near = (c: Ccy) => (c === 'INR' ? 1 : 0.05);
/**
 * How far an invoice's stated total is from the sum of its lines: above zero when it asks for more, null when they agree
 * within rounding (#1423). Each line may be rounded by itself, so a long invoice is allowed half a unit a line.
 */
export function totalGap(total: number, lines: readonly { amount: number }[], c: Ccy): number | null {
  const gap = Math.round((total - lines.reduce((a, l) => a + l.amount, 0)) * 100) / 100;
  return Math.abs(gap) <= Math.max(near(c), (c === 'INR' ? 0.5 : 0.005) * lines.length) + 1e-9 ? null : gap;
}

export function chargeFromText(t: string): ChargeCode {
  const s = t.toLowerCase();
  if (/gst|igst|cgst|sgst|vat|\btax\b/.test(s)) return 'TAX';
  // EU carbon surcharges (#1034), before fuel: "FuelEU" is not a fuel surcharge
  if (/\bfuel ?eu\b/.test(s)) return 'FUELEU';
  if (/\b(eu ?)?ets\b|\beua\b|emissions? trading|(emissions?|carbon) surcharge/.test(s)) return 'ETS';
  // whole words where a short word hides inside longer ones: "airport" and "transport" are not "port",
  // "repair" and "chair" are not "air", "dock" is not "doc", "database" is not "base" (#338)
  if (/demurr|\bport storage|storage at (the )?port\b|ground rent/.test(s)) return 'DEMURRAGE';
  if (/detention/.test(s)) return 'DETENTION';
  // road extras (#387): unloading before loading, toll as a word
  if (/\bunload/.test(s)) return 'UNLOADING';
  if (/\bloading\b|\bload(ing)? charge/.test(s)) return 'LOADING';
  if (/\btolls?\b|\bfastag\b/.test(s)) return 'TOLL';
  if (/multi.?(point|drop|stop)|(extra|additional) (stop|drop|point|delivery point)/.test(s)) return 'STOP';
  if (/storage|warehous/.test(s) && !/\bport\b/.test(s)) return 'STORAGE';
  if (/baf|bunker|fuel|fsc|myc/.test(s)) return 'FUEL';
  if (/thc|terminal/.test(s)) return 'THC';
  if (/delivery order|\bdo\b|d\.o\./.test(s)) return 'DO';
  if (/\bdoc(?!k)|b\/l fee|bl fee|awb fee/.test(s)) return 'DOC';
  if (/freight|transport|haulage|trucking|\bbase\b|line ?haul|carriage|\bocean\b|\bair\b/.test(s)) return 'BASE';
  return 'OTHER';
}

// ---------- rate cards from the market (seed) ----------
/** Marks a made-up card wherever its source is shown (rule 8); the sandbox seed also uses it to know a card is its own. */
export const SAMPLE_CARD_SOURCE = 'sample data: made-up rates for practice, not a real contract';
/** Road truck types a sample card prices: the three the load builder books, plus 32 ft single axle and open-body trucks. */
const ROAD_TYPES = ['Tata 407 (2.5 t)', '20 ft SXL (7 t)', '32 ft MXL (15 t)'] as const;
function roadBase(partyId: string, tpl: { mode: Mode; from: string; to: string; transitH: number }, laneId: string): Record<string, number> {
  const eq = (type: string): Equipment => ({ mode: 'road', type, count: 1, utilVol: 0, utilWt: 0, label: '' });
  const out: Record<string, number> = {};
  for (const t of ROAD_TYPES) out[t] = quote(partyId, tpl, eq(t), 1, 1, laneId).rate;
  const r10 = (v: number) => Math.round(v / 10) * 10;
  out['32 ft SXL (9 t)'] = r10(out['32 ft MXL (15 t)'] * 0.84);
  out['20 ft SXL open (7 t)'] = r10(out['20 ft SXL (7 t)'] * 0.93);
  out['32 ft MXL open (15 t)'] = r10(out['32 ft MXL (15 t)'] * 0.94);
  return out;
}
/** Made-up diesel clauses (#387), one per Indian road carrier. */
const SAMPLE_FUEL: Record<string, FuelClause> = {
  DLV: { baseInrPerL: 88, stepInr: 1, pctPerStep: 0.5 },
  TCI: { baseInrPerL: 89, stepInr: 0.5, pctPerStep: 0.25 },
  VRL: { baseInrPerL: 87.5, stepInr: 1, pctPerStep: 0.6 },
};
/** Made-up extras (#387). Detention by the hour and extra stops are on some carriers only: they need dock gate times and stop counts. */
function sampleExtras(partyId: string, km: number): ExtraCharge[] {
  const toll = (perKm: number) => Math.max(200, Math.round((km * perKm) / 10) * 10);
  const x = (code: ChargeCode, unit: ExtraCharge['unit'], rate: number, note: string, freeH?: number): ExtraCharge => ({ code, unit, rate, ccy: 'INR', note, ...(freeH != null ? { freeH } : {}) });
  if (partyId === 'TCI')
    return [x('LOADING', 'shipment', 1200, 'Loading by the carrier’s crew at origin'), x('UNLOADING', 'shipment', 1200, 'Unloading by the carrier’s crew'), x('STOP', 'stop', 1500, 'Each delivery point after the first'), x('TOLL', 'shipment', toll(2.1), 'Fixed per trip on this lane')];
  if (partyId === 'VRL')
    return [x('DETENTION', 'hour', 300, 'Truck held at the delivery dock', 8), x('LOADING', 'shipment', 1800, 'Loading by the carrier’s crew at origin'), x('STOP', 'stop', 1200, 'Each delivery point after the first'), x('TOLL', 'shipment', toll(2.6), 'Fixed per trip on this lane')];
  return [x('DETENTION', 'hour', 350, 'Truck held at the delivery dock', 6), x('LOADING', 'shipment', 1500, 'Loading by the carrier’s crew at origin'), x('UNLOADING', 'shipment', 1500, 'Unloading by the carrier’s crew'), x('TOLL', 'shipment', toll(2.4), 'Fixed per trip on this lane')];
}

// Sample cards for the sandbox only (seeded with the practice data, samplecards.ts; the button is gated by canSimulate),
// so they cover the simulator's own lanes.
export function marketCards(now: number): RateCard[] {
  const out: RateCard[] = [];
  const seen = new Set<string>();
  for (const p of PROFILES)
    p.legs.forEach((leg) => {
      for (const party of eligibleParties(leg.mode, leg.from)) {
        const id = `rc:${party.id}:${leg.from}:${leg.to}`;
        if (seen.has(id)) continue;
        seen.add(id);
        const tpl = { mode: leg.mode, from: leg.from, to: leg.to, transitH: leg.transitH };
        const eq = (type: string, mode: Mode): Equipment => ({ mode, type, count: 1, utilVol: 0, utilWt: 0, label: '' });
        let base: Record<string, number> = {};
        let basis: RateCard['basis'] = 'trip';
        let ccy: Ccy = 'INR';
        const charges: RateCharge[] = [];
        let demurrage: RateCard['demurrage'];
        let storage: RateCard['storage'];
        let detention: RateCard['detention'];
        let fuel: FuelClause | undefined;
        let extras: ExtraCharge[] | undefined;
        if (leg.mode === 'ocean') {
          basis = 'container';
          ccy = 'USD';
          base = Object.fromEntries(['20GP', '40GP', '40HC', 'LCL'].map((t) => [t, quote(party.id, tpl, eq(t, 'ocean'), 1, 1, p.id).rate])); // LCL: per W/M (#180)
          charges.push({ code: 'FUEL', amount: 95, ccy: 'USD', per: 'container' }, { code: 'DOC', amount: 45, ccy: 'USD', per: 'shipment' });
          if (LOC[leg.to].country === 'IN') charges.push({ code: 'THC', amount: 7800, ccy: 'INR', per: 'container' }, { code: 'DO', amount: 4500, ccy: 'INR', per: 'shipment' });
          else charges.push({ code: 'THC', amount: 210, ccy: 'EUR', per: 'container' });
          demurrage = { freeDays: 4, perDay: 85, ccy: 'USD' };
          detention = { freeDays: 5, perDay: 40, ccy: 'USD' };
        } else if (leg.mode === 'air') {
          basis = 'kg';
          ccy = 'USD';
          const q = quote(party.id, tpl, eq('Loose', 'air'), 1000, 1, p.id);
          base = { '*': +(q.rate / 1000).toFixed(2) };
          charges.push({ code: 'FUEL', amount: 0.55, ccy: 'USD', per: 'kg' }, { code: 'DOC', amount: 35, ccy: 'USD', per: 'shipment' });
          storage = { freeHours: 48, perKgDay: 4.5, ccy: 'INR' };
        } else if (leg.mode === 'warehouse') {
          basis = 'pallet-day';
          base = { '*': 38 };
        } else {
          const q = quote(party.id, tpl, eq('32 ft MXL (15 t)', 'road'), 1, 1, p.id);
          ccy = q.ccy;
          base = { '*': q.rate };
          // Indian road (#430): a rate per truck type, a diesel clause and the extras the carrier may bill
          if (LOC[leg.from].country === 'IN') {
            base = { ...base, ...roadBase(party.id, tpl, p.id) };
            fuel = SAMPLE_FUEL[party.id] ?? SAMPLE_FUEL.DLV;
            extras = sampleExtras(party.id, distanceKm(leg.from, leg.to));
          }
        }
        out.push({ id, version: 1, partyId: party.id, from: leg.from, to: leg.to, mode: leg.mode, ccy, basis, base, charges, demurrage, detention, storage, validFrom: now - 180 * D, validTo: now + 185 * D, source: SAMPLE_CARD_SOURCE, ...(fuel ? { fuel } : {}), ...(extras ? { extras } : {}) });
      }
    });
  return out;
}

// ---------- contract basis for one leg of one shipment ----------
export interface Expected {
  code: ChargeCode;
  amount: number;
  ccy: Ccy;
  why: string;
  /** set when the amount rests on an assumption (#1390): what was assumed, in words */
  estimate?: string;
}
export interface LegContract {
  shipmentId: string;
  legSeq: number;
  partyId: string;
  source: 'tender' | 'ratecard' | 'none';
  allIn: boolean;
  card?: { id: string; version: number; publishedBy: string; publishedAt: number };
  expected: Expected[];
  container?: Terms;
  missingTerms?: Partial<Record<ChargeCode, string>>;
  evidenceMissing: ChargeCode[];
  delivered: boolean;
  /** what the card allows, in words, when there is a card (#387) */
  allows?: string;
}

export interface CardState extends RateCard {
  publishedBy: string;
  publishedAt: number;
  history: { version: number; publishedBy: string; publishedAt: number }[];
  /** every version published, oldest first, so a leg is priced on the terms in force when it moved (#477) */
  versions?: (RateCard & { publishedBy: string; publishedAt: number })[];
  /** after a merge (#744): what the duplicates' cards agreed, used only for dates this card does not cover */
  earlier?: (RateCard & { publishedBy: string; publishedAt: number })[];
  /** the ids of the cards merged into this one */
  mergedFrom?: string[];
}
/**
 * The version of a card in force at a moment: the newest version whose validity covers it, or the newest version
 * when none does. Without this a rate revision reprices legs that moved before it (#477).
 */
export function cardAt(card: CardState, t: number): CardState {
  const vs = card.versions;
  if (!vs?.length || !Number.isFinite(t)) return card;
  const fit = vs.filter((v) => (v.validFrom ?? -Infinity) <= t && t <= (v.validTo ?? Infinity)).sort((a, b) => b.version - a.version)[0];
  if (!fit) {
    const old = card.earlier?.filter((v) => (v.validFrom ?? -Infinity) <= t && t <= (v.validTo ?? Infinity)).sort((a, b) => b.publishedAt - a.publishedAt)[0];
    if (old) return { ...old, history: card.history, versions: vs, earlier: card.earlier };
  }
  if (!fit || fit.version === card.version) return card;
  return { ...fit, history: card.history, versions: vs, ...(card.earlier ? { earlier: card.earlier } : {}) };
}
/**
 * The card as one client sees it (#1499). A carrier has one card a lane, and its versions may be agreed for different
 * clients: a client's own versions come before those that hold for everybody, and another client's are left out.
 */
export function cardForClient(card: CardState | undefined, clientId: string): CardState | undefined {
  const all: (RateCard & { publishedBy: string; publishedAt: number })[] = card ? (card.versions?.length ? card.versions : [card]) : [];
  if (!card || !(all.some((v) => v.clientId) || card.earlier?.some((v) => v.clientId))) return card;
  const me = canonicalRef('client', clientId);
  const own = (v: RateCard) => !!v.clientId && canonicalRef('client', v.clientId) === me;
  const pick = (vs: typeof all) => (vs.some(own) ? vs.filter(own) : vs.filter((v) => !v.clientId));
  const mine = pick(all);
  const earlier = pick(card.earlier ?? []);
  const top = mine[mine.length - 1] ?? earlier[earlier.length - 1];
  if (!top) return undefined;
  const { earlier: _all, ...rest } = card;
  void _all;
  return { ...top, history: rest.history, versions: mine, ...(earlier.length ? { earlier } : {}), ...(card.mergedFrom ? { mergedFrom: card.mergedFrom } : {}) };
}

/** Terms used when a leg has no rate card of its own. */
export const DEFAULT_DEMURRAGE = { freeDays: 4, perDay: 85, ccy: 'USD' as Ccy };
/**
 * When a container left the terminal: the pick-up of the road leg that follows the ocean leg, or, where
 * nothing follows, the moment it was available to collect. `est` gives the expected time instead.
 */
export function gateOut(s: ShipmentState, legSeq: number, est = false): number | undefined {
  const leg = s.legs.find((l) => l.seq === legSeq);
  const next = s.legs.find((l) => l.seq === legSeq + 1);
  const m = next?.mode === 'road' ? next.milestones[0] : leg?.milestones.find((x) => x.code === 'AVAILABLE');
  return est ? (m?.act ?? m?.est ?? m?.plannedAt) : m?.act;
}
export function unitsFor(_s: ShipmentState, load?: LoadState) {
  return load?.equipment.mode === 'ocean' || load?.equipment.mode === 'road' ? load.equipment.count : 1;
}

/** Diesel prices and dock gate times, for fuel clauses and detention (#387). */
export interface ChargeEvidence {
  sandbox?: boolean;
  gateOuts?: Map<string, number>; // explicitly supplied actual gate-out evidence
  returns?: Map<string, number>;
  releases?: Map<string, number>;
  /** merged place id -> the place it now reads as (#744) */
  places?: Record<string, string>;
  diesel: Map<number, DieselPrice>;
  /** set only when pricing ahead, as a booking does (#1390): a leg whose week has no diesel price yet and has not
   *  passed by this time is priced at the latest price on record, as an estimate. Never set when auditing an invoice. */
  dieselAheadFrom?: number;
  gates?: Map<string, Gate>;
}
/** Why a card has no price for a size, in words. */
export const noSizeText = (card: RateCard, size: string | undefined) => {
  const has = Object.keys(card.base).join(', ') || 'no size';
  return size ? `No price for ${size} on rate card v${card.version}, which has ${has}.` : `The size of this trip is not on record, and rate card v${card.version} prices by size: ${has}.`;
};
export function legContract(s: ShipmentState, legSeq: number, cards: Map<string, CardState>, loadByShipment: Map<string, LoadState>, ev?: ChargeEvidence): LegContract {
  const leg = s.legs.find((l) => l.seq === legSeq)!;
  const load = loadByShipment.get(s.id);
  const taken = load?.legs.find((l) => l.seq === legSeq)?.accepted;
  const tender = taken?.formula ? undefined : taken; // a price from the practice formula is no agreement (#1513)
  const latest = cardForClient(cards.get(`rc:${leg.partyId}:${leg.from}:${leg.to}`), s.plan.clientId);
  const moved = latest ? cardAt(latest, leg.milestones[0]?.act ?? leg.milestones[0]?.plannedAt ?? NaN) : undefined;
  // a tender sent at the card's price (#1499) is settled by the version it named, extras and all, not as one all-in amount
  const named = tender?.card && tender.partyId === leg.partyId ? (latest?.versions?.find((v) => v.version === tender.card!.version) ?? (latest?.version === tender.card.version ? latest : undefined)) : undefined;
  const card = named && latest ? { ...latest, ...named } : moved;
  const size = leg.details.equipment ?? load?.equipment.type;
  const eqType = String(size ?? '40HC');
  const priced = card && (eqType === 'LCL' && leg.mode === 'ocean' ? (card.base.LCL != null ? 'LCL' : undefined) : sizeOnCard(card.base, size == null ? undefined : eqType));
  // LCL (#180): charged by the revenue tonne; no container of its own, so no per-container charges or demurrage
  const lcl = leg.mode === 'ocean' && eqType === 'LCL';
  const wm = Math.max(1, load?.volumeCbm ?? 0, s.plan.weightKg / 1000);
  const units = lcl ? 0 : unitsFor(s, load);
  const out: LegContract = { shipmentId: s.id, legSeq, partyId: leg.partyId, source: 'none', allIn: false, expected: [], evidenceMissing: [], delivered: leg.milestones[leg.milestones.length - 1].act != null };
  if (card) {
    out.card = { id: card.id, version: card.version, publishedBy: card.publishedBy, publishedAt: card.publishedAt };
    out.allows = allowedText(card);
  }
  if (tender && tender.partyId === leg.partyId && !named) {
    out.source = 'tender';
    out.allIn = true;
    out.expected.push({ code: 'BASE', amount: tender.rate, ccy: tender.ccy, why: `Accepted tender on ${load!.ref}: ${exactMoney(tender.rate, tender.ccy)} all-in` });
  } else if (card && priced == null) {
    // no price for this size: the freight stays unchecked, and another size's price is never used (#1499)
    out.evidenceMissing.push('BASE');
    (out.missingTerms ??= {}).BASE = noSizeText(card, size == null ? undefined : eqType);
  } else if (card) {
    out.source = 'ratecard';
    const per = card.base[priced!];
    const qty = lcl ? +wm.toFixed(2) : card.basis === 'kg' ? s.plan.weightKg : card.basis === 'pallet-day' ? Math.max(1, Number(leg.details.pallets ?? 10)) * Math.max(1, Math.round((leg.milestones[leg.milestones.length - 1].plannedAt - leg.milestones[0].plannedAt) / D)) : units;
    out.expected.push({ code: 'BASE', amount: per * qty, ccy: card.ccy, why: `Rate card v${card.version}: ${rateMoney(per, card.ccy)} per ${lcl ? 'W/M' : card.basis === 'kg' ? 'kg' : card.basis === 'container' ? eqType : card.basis} × ${qty.toLocaleString('en-IN')}` });
    for (const c of card.charges) {
      if (leg.mode === 'ocean' && (c.code === 'DEMURRAGE' || c.code === 'DETENTION')) continue;
      if (lcl && c.per === 'container') continue;
      if (card.fuel && c.code === 'FUEL') continue; // the fuel clause replaces a flat fuel charge (#387)
      const q = c.per === 'container' ? units : c.per === 'kg' ? s.plan.weightKg : 1;
      out.expected.push({ code: c.code, amount: c.amount * q, ccy: c.ccy, why: `Rate card v${card.version}: ${rateMoney(c.amount, c.ccy)} per ${c.per}${q > 1 ? ` × ${q.toLocaleString('en-IN')}` : ''}` });
    }
  }
  // said in the invoice check, and so in no letter: a line with no evidence is not disputed
  if (taken?.formula && out.source === 'none' && !out.evidenceMissing.includes('BASE')) {
    out.evidenceMissing.push('BASE');
    (out.missingTerms ??= {}).BASE = `The price on ${load!.ref} came from a formula, not an agreement. Confirm or replace it on the load.`;
  }
  // fuel by the diesel price, on the card's base freight (#387)
  if (card?.fuel && out.source === 'ratecard') {
    const f = fuelLine(card, leg, out.expected[0]?.amount ?? 0, ev?.diesel ?? new Map(), ev?.dieselAheadFrom);
    if (f) out.expected.push(f);
    else out.evidenceMissing.push('FUEL');
  }
  // the contract's extras, from our own events (#387): payable under either basis
  if (card?.extras?.length) {
    const x = extrasFor(card, s, leg, ev?.gates, units);
    for (const e of x.expected) if (!out.expected.some((y) => y.code === e.code)) out.expected.push(e);
    out.evidenceMissing.push(...x.missing);
  }
  // event-derived accessorials: payable under either basis, computed from our own milestones
  const terms = card ?? undefined;
  if (leg.mode === 'ocean' && !lcl) {
    const equipment = String(leg.details.equipment ?? load?.equipment.type ?? '').toUpperCase();
    const anchor = leg.milestones[0]?.act ?? leg.milestones[0]?.plannedAt;
    const usable = card && (ev?.sandbox || (card.publishedBy !== 'system' && card.source !== SAMPLE_CARD_SOURCE)) && anchor >= card.validFrom && anchor <= card.validTo ? card : undefined;
    const rates = usable?.containerTerms?.filter(t => t.equipment === equipment) ?? [];
    const key = s.id + ':' + legSeq;
    const port = (id: string) => ev?.places?.[id] ?? id;
    const origin: NonNullable<Terms['origin']> = { release: ev?.releases?.get(key) };
    const selected: Terms = { source: 'missing', demurrage: usable?.demurrage, detention: usable?.detention };
    for (const t of rates) {
      if (t.direction === 'import' && port(t.port) === port(leg.to)) selected[t.kind] = t;
      if (t.direction === 'export' && port(t.port) === port(leg.from)) origin[t.kind] = t;
    }
    if (origin.demurrage || origin.detention) selected.origin = origin;
    if (selected.demurrage || selected.detention || selected.origin) {
      selected.source = 'rate card';
      selected.name = `${usable!.source || usable!.id} v${usable!.version}${usable!.publishedBy === 'system' ? ' (sample)' : ''}`;
    } else if (ev?.sandbox) {
      selected.source = 'default';
      selected.name = 'No matching terms on file. Sandbox sample';
      selected.demurrage = DEFAULT_DEMURRAGE;
    }
    out.container = selected;
    const act = (code: string) => leg.milestones.find(m => m.code === code)?.act;
    const gate = ev?.gateOuts?.get(key) ?? (s.legs.some(l => l.seq === legSeq + 1 && l.mode === 'road') || ev?.sandbox ? gateOut(s, legSeq) : undefined);
    selected.gate = gate;
    selected.returned = ev?.returns?.get(key);
    for (const kind of ['demurrage', 'detention'] as const) {
      const code = kind === 'demurrage' ? 'DEMURRAGE' : 'DETENTION';
      const windows = kind === 'demurrage' ? [
        { rate: selected.demurrage, start: act('DISCHARGED'), end: gate, label: 'Discharge to gate-out' },
        { rate: origin.demurrage, start: act('RECEIVED'), end: act('LOADED'), label: 'Receipt to loading' },
      ] : [
        { rate: selected.detention, start: gate, end: selected.returned, label: 'Gate-out to empty return' },
        { rate: origin.detention, start: origin.release, end: act('RECEIVED'), label: 'Empty release to receipt' },
      ];
      const priced = windows.filter(w => w.rate);
      if (!priced.length || priced.some(w => w.start == null || w.end == null || w.end < w.start)) {
        out.evidenceMissing.push(code);
        (out.missingTerms ??= {})[code] = priced.length
          ? `${selected.name}. Check dates for ${priced.map(w => w.label).join(' and ')}.`
          : `No matching ${kind} terms on file for ${leg.partyId}, ${leg.from} to ${leg.to}, ${equipment || 'unknown equipment'}.`;
        continue;
      }
      const ccy = priced[0].rate!.ccy;
      let amount = 0;
      const why = priced.map(w => {
        const rate = w.rate!;
        const m = measure(w.start!, w.end!, rate);
        amount += conv(m.amount * units, rate.ccy, ccy);
        return `${w.label}, ${describe(rate)}. ${m.days} days counted, ${m.chargeableDays} charged × ${units} containers`;
      });
      out.expected.push({ code, amount, ccy, why: selected.name + '. ' + why.join('. ') });
    }
  }
  if (leg.mode === 'air') {
    const arr = leg.milestones.find((m) => m.code === 'ARRIVED')?.act;
    const av = leg.milestones.find((m) => m.code === 'AVAILABLE')?.act;
    const st = terms?.storage ?? { freeHours: 48, perKgDay: 4.5, ccy: 'INR' as Ccy };
    if (arr && av) {
      const h = (av - arr) / H;
      const days = Math.max(0, Math.ceil((h - st.freeHours) / 24));
      out.expected.push({ code: 'STORAGE', amount: days * st.perKgDay * s.plan.weightKg, ccy: st.ccy, why: `Arrival → release ${Math.round(h)} h (from events), ${st.freeHours} h free → ${days} chargeable d` });
    } else out.evidenceMissing.push('STORAGE');
  }
  return out;
}

// ---------- the match ----------
export type LineStatus = 'ok' | 'over' | 'under' | 'included' | 'unexpected' | 'no-evidence' | 'duplicate' | 'unmatched' | 'pass' | 'accepted';
export interface LineMatch extends InvoiceLine {
  status: LineStatus;
  shipmentId?: string;
  legSeq?: number;
  expected?: number; // in invoice currency
  variance: number; // billed - expected, invoice currency (positive = overbilled)
  why: string;
  override?: string;
  /** its shipment was found in the archive, not in the live log (#1219) */
  archived?: boolean;
}
export type InvoiceStatus = 'Clean' | 'Review' | 'Disputed' | 'Approved' | 'Exported';
export interface InvoiceState extends Invoice {
  receivedAt: number;
  receivedBy: string;
  source: string;
  matches: LineMatch[];
  holds: string[];
  /** its total less its lines, when they do not agree (`totalGap`); such an invoice is never Clean (#1423) */
  totalOff?: number;
  status: InvoiceStatus;
  overbilled: number; // invoice ccy, sum of positive variance on flagged lines
  overbilledInr: number;
  approvedAmount?: number;
  approvedBy?: string;
  approvedAt?: number;
  dispute?: { lines: number[]; amount: number; note: string; by: string; at: number } & Partial<import('./dispute').DisputeRecord>;
  credit?: number;
  exportBatch?: string;
  duplicateOf?: string;
  /** every line of it, tax and all, is on this earlier invoice under another number: the whole bill is billed twice (#1636) */
  repeatOf?: string;
  usesCardsBy: { by: string; at: number }[];
}

/** The fixed part of a tolerance never exceeds this share of the line, so it cannot swallow a small line (#483). */
export const TOL_ABS_CAP_SHARE = 0.05;
export interface Tolerance {
  /** share of the contract amount, 0.02 for 2% */
  pct: number;
  /** fixed amount in rupees, never more than TOL_ABS_CAP_SHARE of the line */
  absInr: number;
}
export type Tolerances = Partial<Record<ChargeCode, Tolerance>>;
/** The most an admin may set: beyond it an overcharge would pass as a match. */
export const TOL_MAX: Tolerance = { pct: 0.1, absInr: 5000 };
/** Tax is checked against the GST rates and a charge outside the contract has nothing to be near, so neither can be set. */
export const TOL_FIXED: ReadonlySet<ChargeCode> = new Set(['TAX', 'OTHER']);
export const TOL_CODES = () => (Object.keys(DEFAULT_TOLERANCES) as ChargeCode[]).filter((c) => !TOL_FIXED.has(c));
export function toleranceErrors(t: Tolerances): string[] {
  const out: string[] = [];
  for (const [code, v] of Object.entries(t ?? {}) as [ChargeCode, Tolerance][]) {
    if (!Object.hasOwn(DEFAULT_TOLERANCES, code) || TOL_FIXED.has(code)) out.push(`${CHARGE_LABEL[code] ?? code} has no tolerance to set.`);
    else if (!(Number.isFinite(v?.pct) && v.pct >= 0 && v.pct <= TOL_MAX.pct)) out.push(`${CHARGE_LABEL[code]}: the percentage is from 0 to ${TOL_MAX.pct * 100}.`);
    else if (!(Number.isFinite(v.absInr) && v.absInr >= 0 && v.absInr <= TOL_MAX.absInr)) out.push(`${CHARGE_LABEL[code]}: the fixed amount is from ₹0 to ₹${TOL_MAX.absInr.toLocaleString('en-IN')}.`);
  }
  return out;
}
/** Build the event; refuses anyone but an admin, and values out of range. */
export function toleranceEvent(tolerances: Tolerances, isAdmin: boolean): Extract<AuditEvent, { type: 'AUDIT_TOLERANCE_SET' }> {
  if (!isAdmin) throw new Error('Only an admin can set the tolerances.');
  const err = toleranceErrors(tolerances);
  if (err.length) throw new Error(err.join(' '));
  return { type: 'AUDIT_TOLERANCE_SET', tolerances };
}
export interface ToleranceSetting {
  tolerances: Tolerances;
  by: string;
  at: number;
}
/** Every setting, oldest first. One out of range or written as the system is ignored: it is an admin's decision. */
export const projectTolerances = (events: Iterable<KernelEvent>): ToleranceSetting[] => {
  const out: ToleranceSetting[] = [];
  for (const e of events) if (e.type === 'AUDIT_TOLERANCE_SET' && e.actor !== 'system' && e.tolerances && !toleranceErrors(e.tolerances).length) out.push({ tolerances: e.tolerances, by: e.actor, at: e.recordedAt });
  return out;
};
export const DEFAULT_TOLERANCES: Record<ChargeCode, Tolerance> = {
  BASE: { pct: 0.02, absInr: 500 },
  FUEL: { pct: 0.05, absInr: 300 },
  THC: { pct: 0.03, absInr: 300 },
  DO: { pct: 0.03, absInr: 200 },
  DOC: { pct: 0.05, absInr: 200 },
  DEMURRAGE: { pct: 0.05, absInr: 500 },
  STORAGE: { pct: 0.05, absInr: 300 },
  DETENTION: { pct: 0.05, absInr: 500 },
  TAX: { pct: 1, absInr: 1e12 },
  OTHER: { pct: 0, absInr: 0 },
  LOADING: { pct: 0.03, absInr: 200 },
  UNLOADING: { pct: 0.03, absInr: 200 },
  STOP: { pct: 0.03, absInr: 200 },
  TOLL: { pct: 0.05, absInr: 200 },
  ETS: { pct: 0.03, absInr: 200 },
  FUELEU: { pct: 0.03, absInr: 200 },
};

const normRef = (s: string) => s.toUpperCase().replace(/[\s-]/g, '');
const REF_ORDER = ['container', 'mbl', 'mawb', 'hbl', 'hawb', 'lr', 'eway', 'po', 'shipment'];
const refFinder = (ships: Iterable<ShipmentState>) => {
  const idx = buildIndex([...ships]);
  return (ref: string) => {
    const n = normRef(ref);
    for (const t of REF_ORDER) {
      const hit = idx.get(`${t}:${n}`);
      if (hit) return hit;
    }
    return undefined;
  };
};
/**
 * The shipment a billed reference is for: the live one, unless this carrier has no leg on it and an archived one with
 * the same reference (a container used again) was carried by them.
 */
function billedFinder(shipments: Map<string, ShipmentState>, archived: Map<string, ShipmentState>, ids: MergedIds) {
  const live = refFinder(shipments.values());
  const old = refFinder([...archived.values()].filter((s) => !shipments.has(s.id)));
  const carried = (s: ShipmentState | undefined, partyId: string) => !!s?.legs.some((l) => ids.carrier(l.partyId) === ids.carrier(partyId));
  return (ref: string, partyId: string) => {
    const a = live(ref);
    if (a && carried(shipments.get(a), partyId)) return a;
    const b = old(ref);
    return a && !(b && carried(archived.get(b), partyId)) ? a : b;
  };
}
/**
 * The archived shipments an invoice bills for (#1219). A carrier can bill after a delivered shipment was compacted into
 * the archive; without this its invoice reads as "no shipment". Only those billed are taken, so an audit does not
 * carry the whole archive.
 */
export function archivedBilled(events: Iterable<KernelEvent>, shipments: Map<string, ShipmentState>, archived: Map<string, ShipmentState> | undefined): Map<string, ShipmentState> {
  const out = new Map<string, ShipmentState>();
  if (!archived?.size) return out;
  const find = billedFinder(shipments, archived, mergedIds(events));
  for (const e of events)
    if (e.type === 'INVOICE_RECEIVED') {
      const { lines, partyId } = (e as Ev<'INVOICE_RECEIVED'>).invoice;
      for (const l of lines) {
        const id = l.ref ? find(l.ref, partyId) : undefined;
        if (id && !shipments.has(id)) out.set(id, archived.get(id)!);
      }
    }
  return out;
}
/** Live shipments and archived ones in one map; the live one wins. The same map when there is nothing archived. */
export const withArchived = (shipments: Map<string, ShipmentState>, archived: Map<string, ShipmentState> | undefined) => (archived?.size ? new Map([...archived, ...shipments]) : shipments);

export function projectAudit(events: KernelEvent[], shipments: Map<string, ShipmentState>, loads: Map<string, LoadState>, gates?: Map<string, Gate>, sandbox = false, gateOuts?: Map<string, number>, archive?: Map<string, ShipmentState>) {
  const ids = mergedIds(events);
  const archived = archivedBilled(events, shipments, archive);
  const cards = new Map<string, CardState>();
  const fx: { ccy: Ccy; rate: number; date: number; by: string; at: number }[] = [];
  const invoices = new Map<string, InvoiceState>();
  const flow: KernelEvent[] = [];
  const returns = new Map<string, number>(), releases = new Map<string, number>();
  // an archived shipment's own events left the log with it: its container times are read from the archive
  for (const s of archived.values())
    for (const e of s.events) if (e.type === 'CONTAINER_EMPTY_RELEASED' || e.type === 'CONTAINER_RETURNED') (e.type === 'CONTAINER_RETURNED' ? returns : releases).set(e.shipmentId + ':' + e.legSeq, e.at);
  for (const e of events) {
    switch (e.type) {
      case 'CONTAINER_EMPTY_RELEASED':
      case 'CONTAINER_RETURNED':
        (e.type === 'CONTAINER_RETURNED' ? returns : releases).set(e.shipmentId + ':' + e.legSeq, e.at);
        break;
      case 'RATECARD_PUBLISHED': {
        const c = (e as Ev<'RATECARD_PUBLISHED'>).card;
        const prev = cards.get(c.id);
        const history = [...(prev?.history ?? []), { version: c.version, publishedBy: e.actor, publishedAt: e.recordedAt }];
        const versions = [...(prev?.versions ?? []).filter((v) => v.version !== c.version), { ...c, publishedBy: e.actor, publishedAt: e.recordedAt }].sort((a, b) => a.version - b.version);
        if (!prev || c.version >= prev.version) cards.set(c.id, { ...c, publishedBy: e.actor, publishedAt: e.recordedAt, history, versions });
        else cards.set(c.id, { ...prev, history, versions });
        break;
      }
      case 'FX_RATE_SET': {
        const f = e as Ev<'FX_RATE_SET'>;
        fx.push({ ccy: f.ccy, rate: f.rate, date: f.date, by: e.actor, at: e.recordedAt });
        break;
      }
      case 'INVOICE_RECEIVED': {
        const inv = (e as Ev<'INVOICE_RECEIVED'>).invoice;
        invoices.set(inv.id, { ...inv, receivedAt: e.recordedAt, receivedBy: e.actor, source: e.source, matches: [], holds: [], status: 'Review', overbilled: 0, overbilledInr: 0, usesCardsBy: [] });
        break;
      }
      case 'INVOICE_LINE_OVERRIDE':
      case 'INVOICE_APPROVED':
      case 'INVOICE_DISPUTED':
      case 'DISPUTE_SETTLED':
      case 'INVOICE_EXPORTED':
      case 'AUDIT_TOLERANCE_SET':
        flow.push(e);
        break;
    }
  }
  return { cards: foldCards(cards, ids), fx, invoices, flow, shipments, archived, loads, ids, evidence: { diesel: projectDiesel(events), gates, sandbox, returns, releases, gateOuts, ...(ids.none ? {} : { places: ids.places }) } as ChargeEvidence };
}

/** The GST rates a carrier's freight invoice can carry, percent: goods transport and other logistics services. */
export const GST_RATES = [5, 12, 18];
/**
 * 12% ended for goods transport agencies on 22 September 2025, when the rate for one that charges the tax itself went from 6 + 6 to
 * 9 + 9% (Notification No. 15/2025-Central Tax (Rate), 17 September 2025, serial 9 (iii)(b)). 5% stays for one that takes no input credit
 * (serial 9 (iii)(a)) and for goods by sea (Notification No. 11/2017-Central Tax (Rate), serial 9 (ii)). Shipping lines'
 * published India charge lists say "subject to GST @ 18%" beside terminal and handling charges, and a Directorate General of Shipping paper
 * puts port services at 18%, so a sea invoice usually has both. This is what is usual, not a ruling: what fits none of it is only asked about.
 */
const GST_12_ENDED = Date.UTC(2025, 8, 21, 18, 30); // midnight in India
/** The rates freight could usually carry on a day. */
export const gstRatesOn = (date: number) => GST_RATES.filter((r) => r !== 12 || date < GST_12_ENDED);
type Billed = readonly { code: ChargeCode; amount: number }[];
const taxOn = (lines: Billed) => lines.reduce((a, l) => a + (l.code === 'TAX' ? l.amount : 0), 0);
/** The usual ways GST is worked on a freight invoice, and the tax each comes to: one rate on everything, or freight and the rest apart. */
function gstWays(lines: Billed, date: number): { tax: number; pct: number | null; text: string }[] {
  const sum = (f: (c: ChargeCode) => boolean) => lines.reduce((a, l) => a + (l.code !== 'TAX' && f(l.code) ? l.amount : 0), 0);
  const all = sum(() => true);
  const rates = gstRatesOn(date);
  const out: { tax: number; pct: number | null; text: string }[] = rates.map((r) => ({ tax: (all * r) / 100, pct: r, text: `GST ${r}% on freight of ${exactMoney(all, 'INR')}` }));
  // a fuel surcharge is taxed with the freight, or as a charge of its own
  for (const low of new Set([sum((c) => c === 'BASE'), sum((c) => c === 'BASE' || c === 'FUEL')])) {
    if (!(low > 0 && low < all)) continue;
    const said = (f: number, o: number) => `GST ${f ? `${f}%` : 'at nil'} on freight of ${exactMoney(low, 'INR')} and ${o ? `${o}%` : 'nil'} on other charges of ${exactMoney(all - low, 'INR')}`;
    // the rest is at 18%, or a cost passed on with no tax; freight at nil is on reverse charge
    for (const [f, o] of [...rates.filter((r) => r !== 18).map((r) => [r, 18]), [0, 18], ...rates.map((r) => [r, 0])]) out.push({ tax: (low * f + (all - low) * o) / 100, pct: null, text: said(f, o) });
  }
  return out;
}
/** The way an invoice's GST was worked when it is a usual one: its rate, or null for more than one on the invoice. Undefined when none fits. */
export function gstWay(lines: Billed, date: number, slack = 50): { pct: number | null; text: string } | undefined {
  const tax = taxOn(lines);
  return gstWays(lines, date).filter((w) => Math.abs(tax - w.tax) <= Math.max(slack, w.tax * 0.005)).sort((a, b) => Number(a.pct == null) - Number(b.pct == null) || Math.abs(tax - a.tax) - Math.abs(tax - b.tax))[0];
}
/**
 * GST on a carrier invoice (#477). A carrier set up as reverse charge bills no GST (the team pays it itself), so any
 * tax it bills would be paid twice. Otherwise, on a rupee invoice, the tax as a share of the freight must sit at one
 * of the GST rates; anything else (tax on the wrong base, a rate that is no rate) goes to review. The check sits on
 * the first tax line; the others pass. A foreign currency invoice is passed through: its tax is not GST.
 */
function taxLine(inv: InvoiceState, ln: InvoiceLine, base: LineMatch, partyOf: PartyLookup): LineMatch {
  const party = partyOf(inv.partyId);
  if (party?.reverseCharge && ln.amount > 0) return { ...base, status: 'unexpected', expected: 0, variance: ln.amount, why: `${party.name} is set up as reverse charge: it bills no GST and the team pays the tax itself, so this would pay it twice` };
  const taxLines = inv.lines.filter((l) => l.code === 'TAX');
  if (inv.ccy !== 'INR' || taxLines[0]?.n !== ln.n) return { ...base, status: 'pass', why: inv.ccy !== 'INR' ? 'Tax on a foreign currency invoice is passed through' : 'Checked with the first tax line' };
  const tax = taxLines.reduce((a, l) => a + l.amount, 0);
  const freight = inv.lines.filter((l) => l.code !== 'TAX').reduce((a, l) => a + l.amount, 0);
  if (freight <= 0 || tax <= 0) return { ...base, status: 'pass', why: 'No freight to check the tax against' };
  const way = gstWay(inv.lines, inv.date);
  if (way) return { ...base, status: 'ok', expected: +ln.amount.toFixed(2), variance: 0, why: way.text };
  const said = `GST billed is ${((tax / freight) * 100).toFixed(2)}% of the freight on this invoice (${exactMoney(tax, 'INR')} on ${exactMoney(freight, 'INR')})`;
  const most = (freight * 18) / 100;
  // more than the highest rate on everything is over, whatever the charges are
  if (tax > most) return { ...base, status: 'over', expected: +(ln.amount - (tax - most)).toFixed(2), variance: +(tax - most).toFixed(2), why: `${said}; at 18% it would be ${exactMoney(most, 'INR')}` };
  // anything else is a question: the invoice does not say which charge is at which rate
  const ways = gstWays(inv.lines, inv.date).sort((x, y) => x.tax - y.tax);
  const near = ways.filter((w) => w.tax < tax).pop() ?? ways[0];
  const off = +(tax - near.tax).toFixed(2);
  return { ...base, status: 'no-evidence', variance: off, why: `The tax doesn’t match any usual rate. ${said}; ${near.text} would be ${exactMoney(near.tax, 'INR')}, ${exactMoney(Math.abs(off), 'INR')} ${off > 0 ? 'less' : 'more'}` };
}

/** Who a carrier is, for the match's words and the reverse charge check; the team's reference data unless told otherwise. */
export type PartyLookup = (id: string) => { name: string; reverseCharge?: boolean } | undefined;
/**
 * Run the match. Separate from projectAudit so FX can be applied first. `opts.party` names the carriers when they are
 * not the team's own (the prospect audit, #486, works on a prospect's carriers and never on the reference data).
 */
/**
 * The per-leg contract lookup, with its cache. Extracted (#675 slice 4) so a worker-run audit can hand
 * back the contracts it worked out and the main thread rebuilds the same lookup around them; a leg the
 * worker never priced is priced here on first ask, from the same cards and evidence.
 */
export function makeContractFor(
  shipments: Map<string, ShipmentState>,
  cards: Map<string, CardState>,
  loadByShipment: Map<string, LoadState>,
  evidence: ChargeEvidence,
  contracts: Map<string, LegContract> = new Map(),
) {
  return (sid: string, seq: number) => {
    const key = `${sid}|${seq}`;
    let c = contracts.get(key);
    if (!c) {
      const s = shipments.get(sid);
      // an archived shipment is out of this map: no contract is worked out for it (it used to throw)
      c = s ? legContract(s, seq, cards, loadByShipment, evidence) : { shipmentId: sid, legSeq: seq, partyId: '', source: 'none', allIn: false, expected: [], evidenceMissing: [], delivered: false };
      contracts.set(key, c);
    }
    return c;
  };
}

/** Two bills with the same charges at the same amounts, in any order. */
const sameBill = (a: Billed, b: Billed) => {
  const key = (ls: Billed) => ls.map((l) => `${l.code}|${l.amount.toFixed(2)}`).sort().join(' ');
  return a.length > 0 && key(a) === key(b);
};
export function matchInvoices(p: ReturnType<typeof projectAudit>, opts: { party?: PartyLookup } = {}) {
  const { cards, invoices, flow, loads, evidence, archived, ids = NO_MERGES } = p;
  const shipments = withArchived(p.shipments, archived);
  const partyOf: PartyLookup = opts.party ?? ((id) => PARTY[id]);
  const loadByShipment = new Map<string, LoadState>();
  for (const l of loads.values()) if (l.shipmentId) loadByShipment.set(l.shipmentId, l);
  const norm = normRef;
  const findShipment = billedFinder(p.shipments, archived, ids);
  const overrides = new Map<string, Map<number, string>>();
  for (const e of flow)
    if (e.type === 'INVOICE_LINE_OVERRIDE') {
      const o = e as Ev<'INVOICE_LINE_OVERRIDE'>;
      const m = overrides.get(o.invoiceId) ?? new Map();
      m.set(o.line, o.reason);
      overrides.set(o.invoiceId, m);
    }

  // a decided invoice keeps the tolerances it was decided on, so changing them never rewrites what was approved or
  // disputed; an open one is judged on those in force now
  const settings = projectTolerances(flow);
  const decidedAt = new Map<string, number>();
  for (const e of flow) if ((e.type === 'INVOICE_APPROVED' || e.type === 'INVOICE_DISPUTED' || e.type === 'DISPUTE_SETTLED') && !decidedAt.has(e.invoiceId)) decidedAt.set(e.invoiceId, e.recordedAt);

  const list = [...invoices.values()].sort((a, b) => a.receivedAt - b.receivedAt);
  const seenNumber = new Map<string, string>(); // party|number -> invoice id
  const billed = new Map<string, string>(); // shipment|leg|code -> invoice id (first)
  const contracts = new Map<string, LegContract>();
  const contractFor = makeContractFor(shipments, cards, loadByShipment, evidence, contracts);

  for (const inv of list) {
    const ov = overrides.get(inv.id);
    const carrier = ids.carrier(inv.partyId); // a merged duplicate bills as the carrier that stayed (#744)
    const numKey = `${carrier}|${norm(inv.number)}`;
    // a credit note (negative total) is not a second receipt of the invoice it credits, and it does not
    // claim the number against a later invoice either
    if (inv.total < 0) { /* credit note: no duplicate marking */ }
    else if (seenNumber.has(numKey)) inv.duplicateOf = seenNumber.get(numKey);
    else seenNumber.set(numKey, inv.id);
    const used = new Set<string>();
    const firsts = new Set<string>(); // the invoices that billed this one's charges before it
    const until = decidedAt.get(inv.id) ?? Infinity;
    const inForce = settings.filter((x) => x.at <= until);
    const setting = inForce[inForce.length - 1];
    inv.matches = inv.lines.map((ln) => {
      const base: LineMatch = { ...ln, status: 'unmatched', variance: 0, why: '' };
      // a negative line is a credit against an earlier billing, not a second billing of the same charge:
      // it is never duplicate or without basis, and it does not claim the billed slot for that charge
      if (ln.amount < 0) return { ...base, status: 'under', expected: 0, variance: ln.amount, why: 'Credit line: it reduces what was billed earlier, so nothing is claimed back on it' };
      if (inv.duplicateOf) return { ...base, status: 'duplicate', variance: ln.amount, why: `Invoice number already received (${inv.number})` };
      if (ln.code === 'TAX') return taxLine(inv, ln, base, partyOf);
      const sid = findShipment(ln.ref, inv.partyId);
      if (!sid) return { ...base, why: `No shipment matches “${ln.ref}”` };
      const s = shipments.get(sid)!;
      const leg = s.legs.find((l) => ids.carrier(l.partyId) === carrier);
      if (!leg) return { ...base, shipmentId: sid, status: 'unexpected', variance: ln.amount, why: `${partyOf(inv.partyId)?.name ?? inv.partyId} didn’t carry any leg of ${s.plan.ref}` };
      const c = contractFor(sid, leg.seq);
      if (c.card && c.source === 'ratecard') used.add(`${c.card.publishedBy}|${c.card.publishedAt}`);
      const bk = `${sid}|${leg.seq}|${ln.code}`;
      const first = billed.get(bk);
      if (first && first !== inv.id) firsts.add(first);
      if (first && first !== inv.id) return { ...base, shipmentId: sid, legSeq: leg.seq, status: 'duplicate', variance: ln.amount, why: `Already billed on invoice ${invoices.get(first)?.number}` };
      billed.set(bk, inv.id);
      const exp = c.expected.find((x) => x.code === ln.code);
      let m: LineMatch;
      if (!exp) {
        if (c.allIn && (ln.code === 'FUEL' || ln.code === 'THC' || ln.code === 'DO' || ln.code === 'DOC' || ln.code === 'ETS' || ln.code === 'FUELEU'))
          m = { ...base, shipmentId: sid, legSeq: leg.seq, status: 'included', expected: 0, variance: ln.amount, why: 'Included in the all-in tender rate' };
        else if (c.evidenceMissing.includes(ln.code)) m = { ...base, shipmentId: sid, legSeq: leg.seq, status: 'no-evidence', why: c.missingTerms?.[ln.code] ?? 'The milestones that prove this charge haven’t been reported yet' };
        else if (c.source === 'none') m = { ...base, shipmentId: sid, legSeq: leg.seq, status: 'no-evidence', why: 'No rate card or tender for this carrier and lane' };
        else m = { ...base, shipmentId: sid, legSeq: leg.seq, status: 'unexpected', expected: 0, variance: ln.amount, why: `No contract basis for “${ln.description}”${c.allows ? `: ${c.allows}` : ''}` };
      } else {
        const e = conv(exp.amount, exp.ccy, inv.ccy);
        const eInr = conv(e, inv.ccy, 'INR');
        const tol = conv(toleranceFor(ln.code, eInr, setting?.tolerances), 'INR', inv.ccy);
        const v = ln.amount - e;
        // a line that matches only because someone widened the tolerance: they cannot also approve it, as with a rate card
        if (setting && v > 0 && v <= tol) {
          const fits = (t?: Tolerances) => v <= conv(toleranceFor(ln.code, eInr, t), 'INR', inv.ccy);
          inForce.forEach((x, i) => fits(x.tolerances) && !fits(inForce[i - 1]?.tolerances) && used.add(`${x.by}|${x.at}`));
        }
        // nothing is due (inside free time, no stop after the first): any amount billed is over, whatever the tolerance (#387)
        const nothingDue = (e === 0 && ln.amount > 0) || (c.container && (ln.code === 'DEMURRAGE' || ln.code === 'DETENTION') && v > 0.005);
        m = { ...base, shipmentId: sid, legSeq: leg.seq, expected: e, variance: v, status: nothingDue ? 'over' : Math.abs(v) <= tol ? 'ok' : v > 0 ? 'over' : 'under', why: exp.why + (exp.ccy !== inv.ccy ? ` (converted at ${fxRate(exp.ccy)}/${fxRate(inv.ccy)})` : '') };
        if (ln.code === 'BASE' && !c.delivered) inv.holds.push(`${s.plan.ref}: billed before delivery`);
      }
      if (ov?.has(ln.n)) m = { ...m, status: 'accepted', override: ov.get(ln.n) };
      return m;
    });
    // a bill sent again under another number would be paid again in full, so its tax is billed twice with it
    const twin = firsts.size === 1 ? invoices.get([...firsts][0]) : undefined;
    if (twin && sameBill(inv.lines, twin.lines) && inv.matches.every((m) => m.status === 'duplicate' || (m.code === 'TAX' && m.status !== 'accepted'))) {
      inv.repeatOf = twin.id;
      inv.matches = inv.matches.map((m) => (m.code === 'TAX' ? { ...m, status: 'duplicate', expected: undefined, variance: m.amount, why: `Already billed on invoice ${twin.number}` } : m));
    }
    if (archived.size) for (const m of inv.matches) if (m.shipmentId && archived.has(m.shipmentId)) m.archived = true;
    // POD hold
    for (const sid of new Set(inv.matches.map((m) => m.shipmentId).filter(Boolean) as string[])) {
      const s = shipments.get(sid)!;
      if (s.actualDelivery && !s.podUploaded && ids.carrier(s.legs[s.legs.length - 1].partyId) === carrier) inv.holds.push(`${s.plan.ref}: proof of delivery not received`);
    }
    // a total its lines do not come to is never clean (#1423). A credit note is matched to its dispute, not paid
    const off = totalGap(inv.total, inv.lines, inv.ccy);
    if (off != null) {
      inv.totalOff = off;
      if (!(inv.total < 0)) inv.holds.push(`The lines come to ${money(inv.total - off, inv.ccy)} and the total says ${money(inv.total, inv.ccy)}: ${money(Math.abs(off), inv.ccy)} ${off > 0 ? 'more' : 'less'} than the lines`);
    }
    inv.holds = [...new Set(inv.holds)];
    inv.usesCardsBy = [...used].map((u) => ({ by: u.split('|')[0], at: Number(u.split('|')[1]) }));
    const flagged = inv.matches.filter((m) => m.status === 'over' || m.status === 'included' || m.status === 'unexpected' || m.status === 'duplicate');
    inv.overbilled = flagged.reduce((a, m) => a + Math.max(0, m.variance), 0);
    inv.overbilledInr = conv(inv.overbilled, inv.ccy, 'INR');
    const clean = !inv.holds.length && inv.matches.every((m) => m.status === 'ok' || m.status === 'pass' || m.status === 'accepted' || m.status === 'under');
    inv.status = clean ? 'Clean' : 'Review';
  }
  for (const e of flow) {
    const id = (e as { invoiceId?: string }).invoiceId;
    const inv = id ? invoices.get(id) : undefined;
    if (e.type === 'INVOICE_APPROVED' && inv) {
      inv.status = 'Approved';
      inv.approvedAmount = (e as Ev<'INVOICE_APPROVED'>).amount;
      inv.approvedBy = e.actor;
      inv.approvedAt = e.recordedAt;
    } else if (e.type === 'INVOICE_DISPUTED' && inv && inv.status !== 'Approved' && inv.status !== 'Exported') {
      const d = e as Ev<'INVOICE_DISPUTED'>;
      inv.status = 'Disputed';
      inv.dispute = { lines: d.lines, amount: d.amount, note: d.note, by: e.actor, at: e.recordedAt };
      // the letter and what went with it (#415)
      if (d.letter) inv.dispute.letter = d.letter;
      if (Array.isArray(d.attached)) inv.dispute.attached = d.attached;
      if (Array.isArray(d.missing)) inv.dispute.missing = d.missing;
    } else if (e.type === 'DISPUTE_SETTLED' && inv) {
      const d = e as Ev<'DISPUTE_SETTLED'>;
      inv.credit = d.credit;
      inv.status = 'Approved';
      inv.approvedAmount = inv.total - d.credit;
      inv.approvedBy = e.actor;
      inv.approvedAt = e.recordedAt;
    } else if (e.type === 'INVOICE_EXPORTED') {
      const x = e as Ev<'INVOICE_EXPORTED'>;
      for (const iid of x.invoiceIds) {
        const i = invoices.get(iid);
        if (i && i.status === 'Approved') {
          i.status = 'Exported';
          i.exportBatch = x.batch;
        }
      }
    }
  }
  return { invoices: list.reverse(), contracts, contractFor, loadByShipment };
}

// ---------- accruals: delivered or moving, not yet approved ----------
export interface AccrualRow {
  shipmentId: string;
  legSeq: number;
  partyId: string;
  month: string; // yyyy-mm of delivery (actual or predicted)
  expectedInr: number;
  invoicedInr: number;
  state: 'accrue' | 'invoiced';
}
export function accruals(shipments: Map<string, ShipmentState>, contractFor: (sid: string, seq: number) => LegContract, invoices: InvoiceState[]): AccrualRow[] {
  // the FX rates once for the whole call (#1472): conv asked for both rates again on every
  // non-rupee charge, and at 10,000 shipments the expected charges are some 75,000 of them.
  // The arithmetic per charge is conv's own, in the same order, so every figure is identical.
  const inrRate = fxRate('INR');
  const usdRate = fxRate('USD');
  const eurRate = fxRate('EUR');
  const toInr = (v: number, ccy: Ccy) => (ccy === 'INR' ? v : (v * (ccy === 'USD' ? usdRate : eurRate)) / inrRate);
  const approved = new Map<string, number>();
  for (const inv of invoices)
    if (inv.status === 'Approved' || inv.status === 'Exported')
      for (const m of inv.matches)
        if (m.shipmentId && m.legSeq) {
          const key = `${m.shipmentId}|${m.legSeq}`;
          approved.set(key, (approved.get(key) ?? 0) + toInr(m.amount, inv.ccy));
        }
  const rows: AccrualRow[] = [];
  const months = new Map<number, string>(); // each month word kept for the call: a handful cover every row
  for (const s of shipments.values()) {
    for (const l of s.legs) {
      let started = false;
      for (const m of l.milestones)
        if (m.act != null) {
          started = true;
          break;
        }
      if (!started) continue;
      const c = contractFor(s.id, l.seq);
      if (c.source === 'none') continue;
      let exp = 0;
      for (const x of c.expected) exp += x.ccy === 'INR' ? x.amount : (x.amount * (x.ccy === 'USD' ? usdRate : eurRate)) / inrRate;
      const inv = approved.size ? (approved.get(`${s.id}|${l.seq}`) ?? 0) : 0;
      const t = l.milestones[l.milestones.length - 1].act ?? s.predictedEta;
      const d = new Date(t);
      const mk = d.getFullYear() * 12 + d.getMonth();
      let month = months.get(mk);
      if (month == null) months.set(mk, (month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`));
      rows.push({ shipmentId: s.id, legSeq: l.seq, partyId: l.partyId, month, expectedInr: exp, invoicedInr: inv, state: inv > 0 ? 'invoiced' : 'accrue' });
    }
  }
  return rows;
}

/** Freight with no approved invoice yet, at contract cost: every leg that has started, so one still on its way and one
 *  whose bill is in review count too. The one definition of this figure (Accruals, Payables & cash). */
export const accruedTotal = (rows: AccrualRow[]) => rows.reduce((a, r) => a + (r.state === 'accrue' ? r.expectedInr : 0), 0);

// ---------- simulated carrier invoices ----------
export function simInvoices(shipments: Map<string, ShipmentState>, contractFor: (sid: string, seq: number) => LegContract, existing: InvoiceState[], now: number, max = 30): Invoice[] {
  const have = new Set(existing.flatMap((i) => i.matches.map((m) => `${m.shipmentId}|${i.partyId}`)));
  const out: Invoice[] = [];
  const dupPool: Invoice[] = [];
  for (const s of [...shipments.values()].sort((a, b) => (a.actualDelivery ?? 0) - (b.actualDelivery ?? 0))) {
    if (out.length >= max) break;
    for (const l of s.legs) {
      const end = l.milestones[l.milestones.length - 1].act;
      if (end == null || have.has(`${s.id}|${l.partyId}`)) continue;
      const r = rng(Number.parseInt(hash(`inv:${s.id}:${l.seq}`).slice(0, 8), 36) >>> 0);
      const date = end + (1 + r() * 5) * D;
      if (date > now) continue;
      const c = contractFor(s.id, l.seq);
      if (c.source === 'none') continue;
      const party = PARTY[l.partyId];
      const ccy = c.expected[0]?.ccy ?? 'INR';
      const ref = String(l.details.container ?? s.plan.refs.MAWB ?? l.details.lr ?? s.plan.ref);
      const lines: InvoiceLine[] = [];
      for (const e of c.expected) {
        if (e.amount <= 0) continue;
        lines.push({ n: lines.length + 1, code: e.code, description: CHARGE_LABEL[e.code], ref, amount: +conv(e.amount, e.ccy, ccy).toFixed(2) });
      }
      const roll = r();
      if (roll < 0.62) {
        /* clean */
      } else if (roll < 0.74) {
        const b = lines.find((x) => x.code === 'BASE');
        if (b) b.amount = +(b.amount * (1.03 + r() * 0.09)).toFixed(2);
      } else if (roll < 0.84) {
        const dm = lines.find((x) => x.code === 'DEMURRAGE' || x.code === 'STORAGE');
        if (dm) dm.amount = +(dm.amount + conv(85 * (2 + Math.floor(r() * 3)), 'USD', ccy)).toFixed(2);
        else if (l.mode === 'road') lines.push({ n: lines.length + 1, code: 'DETENTION', description: 'Truck detention at unloading, 8 h', ref, amount: +conv(2400, 'INR', ccy).toFixed(2) });
        else lines.push({ n: lines.length + 1, code: 'OTHER', description: 'Handling surcharge', ref, amount: +conv(120, 'USD', ccy).toFixed(2) });
      } else if (roll < 0.9) {
        if (c.allIn) lines.push({ n: lines.length + 1, code: 'THC', description: 'Terminal handling charges', ref, amount: +conv(7800, 'INR', ccy).toFixed(2) });
        else lines.push({ n: lines.length + 1, code: 'OTHER', description: 'Congestion surcharge', ref, amount: +conv(150, 'USD', ccy).toFixed(2) });
      } else if (roll < 0.97) {
        const b = lines.find((x) => x.code === 'BASE');
        if (b) b.amount = +(b.amount * (0.985 + r() * 0.01)).toFixed(2); // small under-billing within tolerance
      }
      if (ccy === 'INR' && l.mode === 'road' && LOC[l.from].country === 'IN') {
        const sub = lines.reduce((a, x) => a + x.amount, 0);
        lines.push({ n: lines.length + 1, code: 'TAX', description: 'GST 18% (GTA)', ref, amount: +(sub * 0.18).toFixed(2) });
      }
      const inv: Invoice = { id: `I${hash(`inv:${s.id}:${l.seq}`).slice(0, 9).toUpperCase()}`, partyId: l.partyId, number: `${party.code}-${String(Math.floor(r() * 9e6) + 1e6)}`, date, ccy, lines, total: +lines.reduce((a, x) => a + x.amount, 0).toFixed(2) };
      out.push(inv);
      if (r() < 0.05) dupPool.push(inv);
      if (out.length >= max) break;
    }
  }
  // a carrier re-sends an invoice it already sent
  for (const d of dupPool.slice(0, 2)) out.push({ ...d, id: `I${hash(`dup:${d.id}`).slice(0, 9).toUpperCase()}`, date: d.date + 3 * D });
  return out;
}

export const partyList = PARTIES;

/**
 * How far a billed line may sit from the contract amount, in INR: the charge's percentage, or its fixed
 * amount capped at TOL_ABS_CAP_SHARE of the line, whichever is larger (#483). On a large line the fixed
 * amount is unchanged; on a small line it no longer passes a double-digit percentage overcharge.
 */
export function toleranceFor(code: ChargeCode, expectedInr: number, set: Tolerances = {}): number {
  const t = (TOL_FIXED.has(code) ? undefined : set[code]) ?? DEFAULT_TOLERANCES[code];
  return Math.max(t.pct * expectedInr, Math.min(t.absInr, TOL_ABS_CAP_SHARE * Math.abs(expectedInr)));
}
