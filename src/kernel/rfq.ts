// Lane tenders (#97): ask carriers to quote for a lane, compare the bids, award the volume.
//
// A tender lists lanes with the monthly volume on offer. Carriers bid a rate per unit and a monthly capacity,
// entered by hand, pasted from a sheet, or (practice data only) generated. Each bid is ranked on what a
// shipment is expected to cost with that carrier:
//
//   price per shipment          the bid rate × units per shipment, in rupees (a quoted figure)
//   expected lateness cost      chance of a late leg × days late when late × the cost of a day late
//                               (an estimate: the chance and days come from the carrier's delivered legs on the
//                               lane, or in the mode when the lane has too few, and the cost of a day is a
//                               setting on the tender, labelled as an assumption)
//
// The suggested award fills each lane's volume from the lowest estimated cost upwards, within each bid's
// capacity and a cap on any one carrier's share. With a cost that is linear in volume, filling cheapest first
// is the best split under these limits. A person approves the award, and the award is checked in code:
// shares add up to no more than the volume, each share fits the bid's capacity, the bid belongs to the lane.
// Approving publishes each winning bid as the lane's rate card for that carrier, so billing and invoice
// audit use it from then on.
import type { Mode, ShipmentState } from './types';
import type { CardState, RateCard } from './audit';
import { conv } from './audit';
import type { Ccy } from './orders';
import { legSla } from './sla';
import { LOC, PARTIES } from './ref';
import { wilson } from './stats';
import { hash, rng } from './ids';
import { legKm, quoteCo2 } from './carbon';
import { bidId, laneKey, LANE_MIN_LEGS, type Award, type Bid, type BidState, type Rfq, type RfqLane } from './rfqseam';

export {
  awardErrors, bidId, cardsFor, DEFAULT_COUNTER, DEFAULT_MAX_SHARE, filterTenders, laneKey, laneLabel,
  LANE_MIN_LEGS, projectRfqs, RFQ_EVENT_FAMILY, validCounter,
  type Award, type Bid, type BidState, type CounterLimits, type Rfq, type RfqEvent, type RfqLane,
  type RfqState, type TenderQueue,
} from './rfqseam';

const H = 3600_000;
const D = 864e5;

// ---------- how a carrier has performed ----------
export interface Perf {
  partyId: string;
  basis: 'lane' | 'mode' | 'none';
  n: number;
  late: number;
  pLate: number; // share of legs late
  lo: number;
  hi: number;
  daysWhenLate: number; // mean days late among late legs
}
/** A carrier's delivered legs on the lane (or in the mode, when the lane has too few) since `since`. */
export function carrierPerf(ships: Iterable<ShipmentState>, partyId: string, lane: Pick<RfqLane, 'mode' | 'from' | 'to'>, since: number): Perf {
  const onLane = { n: 0, late: 0, days: 0 };
  const inMode = { n: 0, late: 0, days: 0 };
  for (const s of ships)
    for (const l of s.legs) {
      if (l.partyId !== partyId || l.mode !== lane.mode) continue;
      const end = l.milestones[l.milestones.length - 1];
      if (end.act == null || end.act < since) continue;
      const lateH = (end.act - end.plannedAt) / H;
      const isLate = lateH > legSla(l).etaDriftH;
      for (const r of l.from === lane.from && l.to === lane.to ? [onLane, inMode] : [inMode]) {
        r.n++;
        if (isLate) (r.late++, (r.days += lateH / 24));
      }
    }
  const r = onLane.n >= LANE_MIN_LEGS ? onLane : inMode;
  const basis = onLane.n >= LANE_MIN_LEGS ? 'lane' : inMode.n ? 'mode' : 'none';
  const [lo, hi] = r.n ? wilson(r.late, r.n) : [0, 1];
  return { partyId, basis, n: r.n, late: r.late, pLate: r.n ? r.late / r.n : NaN, lo, hi, daysWhenLate: r.late ? r.days / r.late : NaN };
}
/** For carriers with no delivered legs: the mode's average over all carriers, so a newcomer is neither free nor punished. */
export function modeAverage(perfs: Perf[]): Pick<Perf, 'pLate' | 'lo' | 'hi' | 'daysWhenLate'> {
  const known = perfs.filter((p) => p.n > 0);
  const n = known.reduce((a, p) => a + p.n, 0);
  const late = known.reduce((a, p) => a + p.late, 0);
  const days = known.reduce((a, p) => a + (p.late ? p.daysWhenLate * p.late : 0), 0);
  const [lo, hi] = n ? wilson(late, n) : [0, 1];
  return { pLate: n ? late / n : 0.15, lo, hi, daysWhenLate: late ? days / late : 1 };
}

// ---------- ranking a lane's bids ----------
export interface RankedBid {
  bid: BidState;
  perf: Perf;
  perfFrom: 'lane' | 'mode' | 'mode average';
  priceInr: number; // per shipment, quoted
  currentInr: number | null; // the carrier's current card on the lane, per shipment
  lateDays: number; // expected days late per shipment (estimate)
  lateInr: number; // expected lateness cost per shipment (estimate)
  lateLoInr: number;
  lateHiInr: number;
  costInr: number; // price + expected lateness (estimate)
  maxShare: number; // the most this bid may take: capacity and the tender's cap
  suggested: number; // suggested share of the lane's volume
  /** estimated emissions of a typical shipment with this carrier, kg CO2e (kernel/carbon.ts); null without a weight */
  co2Kg: number | null;
}
export interface LaneRanking {
  lane: RfqLane;
  rows: RankedBid[];
  /** monthly figures for the suggested split and for the cheapest-price split, both estimates */
  suggested: { priceInr: number; lateInr: number; covered: number };
  cheapest: { priceInr: number; lateInr: number; covered: number };
  shortfall: number; // shipments a month no bid covers
}

export const cardRate = (c: CardState | undefined, eq: string) => (c ? (c.base[eq] ?? c.base['*'] ?? null) : null);

/** Fill a lane from the first row down, each row up to its limit. Rows must already be in the order wanted. */
function fill(rows: { maxShare: number }[]): number[] {
  let left = 1;
  return rows.map((r) => {
    const s = Math.max(0, Math.min(r.maxShare, left));
    left -= s;
    return s;
  });
}

export function rankLane(r: Pick<Rfq, 'lateCostPerDayInr' | 'maxShare'>, lane: RfqLane, bids: BidState[], perfOf: (partyId: string) => Perf, cards: Map<string, CardState>, at?: number): LaneRanking {
  const mine = bids.filter((b) => b.laneKey === lane.key);
  const perfs = mine.map((b) => perfOf(b.partyId));
  const avg = modeAverage(perfs);
  const rows: RankedBid[] = mine.map((bid, i) => {
    const perf = perfs[i];
    const known = perf.n > 0;
    const p = known ? perf.pLate : avg.pLate;
    const dl = known ? (perf.late ? perf.daysWhenLate : avg.daysWhenLate) : avg.daysWhenLate;
    const lo = known ? perf.lo : avg.lo;
    const hi = known ? perf.hi : avg.hi;
    const priceInr = conv(bid.rate, bid.ccy, 'INR') * lane.units;
    const cur = cards.get(`rc:${bid.partyId}:${lane.from}:${lane.to}`);
    const comparable = cur && cur.mode === lane.mode && cur.basis === lane.basis &&
      (at == null || (cur.validFrom <= at && at <= cur.validTo));
    const cr = comparable ? cardRate(cur, lane.equipment) : null;
    const lateDays = p * dl;
    const lateInr = lateDays * r.lateCostPerDayInr;
    return {
      bid,
      perf,
      perfFrom: known ? perf.basis as 'lane' | 'mode' : 'mode average',
      priceInr,
      currentInr: cr != null && cur ? conv(cr, cur.ccy, 'INR') * lane.units : null,
      lateDays,
      lateInr,
      lateLoInr: lo * dl * r.lateCostPerDayInr,
      lateHiInr: hi * dl * r.lateCostPerDayInr,
      costInr: priceInr + lateInr,
      maxShare: lane.volume > 0 ? Math.min(r.maxShare, bid.capacity / lane.volume) : 0,
      suggested: 0,
      co2Kg: lane.weightKg ? quoteCo2(bid.partyId, lane.mode, lane.from, lane.to, lane.weightKg).kg : null,
    };
  });
  rows.sort((a, b) => a.costInr - b.costInr || a.priceInr - b.priceInr);
  fill(rows).forEach((s, i) => (rows[i].suggested = s));
  const byPrice = [...rows].sort((a, b) => a.priceInr - b.priceInr);
  const cheap = fill(byPrice);
  const sum = (rs: RankedBid[], shares: number[]) => ({
    priceInr: rs.reduce((a, x, i) => a + shares[i] * lane.volume * x.priceInr, 0),
    lateInr: rs.reduce((a, x, i) => a + shares[i] * lane.volume * x.lateInr, 0),
    covered: shares.reduce((a, s) => a + s, 0),
  });
  const suggested = sum(rows, rows.map((x) => x.suggested));
  return { lane, rows, suggested, cheapest: sum(byPrice, cheap), shortfall: Math.max(0, (1 - suggested.covered) * lane.volume) };
}

/** The suggested award across every lane, ready for a person to adjust and approve. */
export const suggestedAward = (rankings: LaneRanking[]): Award[] => rankings.flatMap((lr) => lr.rows.filter((x) => x.suggested > 1e-9).map((x) => ({ laneKey: lr.lane.key, partyId: x.bid.partyId, bidId: x.bid.id, share: +x.suggested.toFixed(4) })));

// ---------- lanes worth tendering ----------
export interface LaneVolume {
  key: string;
  mode: Mode;
  from: string;
  to: string;
  perMonth: number;
  carriers: string[];
  avgWeightKg: number;
}
/** Lanes by delivered legs a month over the window, busiest first. */
export function laneVolumes(ships: Iterable<ShipmentState>, from: number, to: number): LaneVolume[] {
  const m = new Map<string, LaneVolume & { n: number }>();
  for (const s of ships)
    for (const l of s.legs) {
      if (l.mode === 'warehouse') continue;
      const end = l.milestones[l.milestones.length - 1];
      const t = end.act ?? end.plannedAt;
      if (t < from || t >= to) continue;
      const k = laneKey(l.mode, l.from, l.to);
      const r = m.get(k) ?? { key: k, mode: l.mode, from: l.from, to: l.to, perMonth: 0, carriers: [], avgWeightKg: 0, n: 0 };
      r.n++;
      r.avgWeightKg += (s.plan.weightKg - r.avgWeightKg) / r.n;
      if (!r.carriers.includes(l.partyId)) r.carriers.push(l.partyId);
      m.set(k, r);
    }
  const months = Math.max(1, (to - from) / (30 * D));
  return [...m.values()].map(({ n, ...r }) => ({ ...r, avgWeightKg: Math.round(r.avgWeightKg), perMonth: Math.round((n / months) * 10) / 10 })).sort((a, b) => b.perMonth - a.perMonth);
}
export const DEFAULT_BASIS: Record<Mode, { basis: RateCard['basis']; equipment: string; units: number }> = {
  ocean: { basis: 'container', equipment: '40HC', units: 1 },
  air: { basis: 'kg', equipment: '*', units: 800 },
  road: { basis: 'trip', equipment: '*', units: 1 },
  warehouse: { basis: 'pallet-day', equipment: '*', units: 30 },
};
const SAMPLE_RATE: Record<Mode, { ccy: Ccy; rate: number }> = {
  ocean: { ccy: 'USD', rate: 1800 },
  air: { ccy: 'USD', rate: 3.2 },
  road: { ccy: 'INR', rate: 42000 },
  warehouse: { ccy: 'INR', rate: 25 },
};
/** A made-up transit time for a practice bid, days: the lane's distance at a round speed for the mode, varied by carrier. */
function sampleTransit(partyId: string, lane: RfqLane): number | undefined {
  if (lane.mode === 'warehouse' || !LOC[lane.from] || !LOC[lane.to]) return undefined;
  const perDay = { ocean: 620, air: 6000, road: 420 }[lane.mode];
  const fixed = { ocean: 4, air: 1, road: 0.3 }[lane.mode];
  const vary = 0.85 + rng(parseInt(hash(`transit|${partyId}|${lane.key}`).slice(0, 6), 36))() * 0.35;
  return Math.max(0.5, Math.round((legKm(lane.mode, lane.from, lane.to) / perDay + fixed) * vary * 2) / 2);
}
/** Practice bids from the carriers that run the lane's mode. Only for the sandbox: callers gate on canSimulate. */
export function sampleBids(r: Rfq, cards: Map<string, CardState>, at: number, seed = 1): Bid[] {
  const out: Bid[] = [];
  const rand = rng(seed + r.id.length * 7919);
  for (const lane of r.lanes) {
    const carriers = PARTIES.filter((p) => p.kind === lane.mode);
    for (const p of carriers) {
      if (rand() < 0.2) continue; // not everyone bids
      const cur = cards.get(`rc:${p.id}:${lane.from}:${lane.to}`);
      const cr = cardRate(cur, lane.equipment);
      const ref = cr != null && cur ? { ccy: cur.ccy, rate: cr } : SAMPLE_RATE[lane.mode];
      out.push({
        id: bidId(r.id, p.id, lane.key, at),
        rfqId: r.id,
        partyId: p.id,
        laneKey: lane.key,
        ccy: ref.ccy,
        rate: ((v) => (ref.ccy === 'INR' ? Math.round(v / 10) * 10 : Math.round(v * 100) / 100))(ref.rate * (0.85 + rand() * 0.3)),
        capacity: Math.max(1, Math.round(lane.volume * (0.3 + rand() * 0.6))),
        transitDays: sampleTransit(p.id, lane),
        validTo: at + 365 * D,
        via: 'sample',
        note: 'Practice bid (simulated)',
      });
    }
  }
  return out;
}

/** Bids pasted from a sheet: one per line, `carrier, from, to, rate, currency, capacity per month[, transit days]`. */
export function parseBidSheet(text: string, r: Rfq, at: number): { bids: Bid[]; errors: string[] } {
  const bids: Bid[] = [];
  const errors: string[] = [];
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  lines.forEach((line, i) => {
    const c = line.split(/\t|,/).map((x) => x.trim());
    if (i === 0 && /carrier/i.test(c[0] ?? '')) return; // header row
    const [who, from, to, rateS, ccyS, capS, trS] = c;
    const party = PARTIES.find((p) => p.id.toLowerCase() === (who ?? '').toLowerCase() || p.name.toLowerCase() === (who ?? '').toLowerCase());
    const lane = r.lanes.find((l) => l.from.toLowerCase() === (from ?? '').toLowerCase() && l.to.toLowerCase() === (to ?? '').toLowerCase());
    const rate = Number(rateS);
    const ccy = (ccyS ?? '').toUpperCase() as Ccy;
    const capacity = Number(capS);
    if (!party) return void errors.push(`Line ${i + 1}: no carrier called “${who ?? ''}”.`);
    if (!lane) return void errors.push(`Line ${i + 1}: ${from} → ${to} is not a lane in this tender.`);
    if (party.kind !== lane.mode) return void errors.push(`Line ${i + 1}: ${party.name} does not run ${lane.mode} legs.`);
    if (!(rate > 0)) return void errors.push(`Line ${i + 1}: the rate must be a number above 0.`);
    if (!['INR', 'USD', 'EUR'].includes(ccy)) return void errors.push(`Line ${i + 1}: currency must be INR, USD or EUR.`);
    if (!(capacity > 0)) return void errors.push(`Line ${i + 1}: capacity must be shipments per month, above 0.`);
    bids.push({ id: bidId(r.id, party.id, lane.key, at + i), rfqId: r.id, partyId: party.id, laneKey: lane.key, ccy, rate, capacity, transitDays: Number(trS) > 0 ? Number(trS) : undefined, validTo: at + 365 * D, via: 'sheet' });
  });
  return { bids, errors };
}

/** Recorded contracts ending in the next 90 days. */
export function tenderCalendar(cards: Iterable<CardState>, now: number): CardState[] {
  return [...cards].filter(c => Number.isFinite(c.validTo) && c.validTo >= now && c.validTo <= now + 90 * D).sort((a, b) => a.validTo - b.validTo || a.id.localeCompare(b.id));
}
