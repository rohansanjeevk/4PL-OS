// Spend and category management (#725): what the business buys, positioned and sourced on purpose.
// Internal only (rule 11): spend, rates and savings never appear in anything a client can see.
//
//   categories   approved carrier spend (kernel/spend.ts `spendLines`, the one definition of spend) grouped
//                into sourcing categories: base freight and fuel by mode, port and terminal charges,
//                demurrage and detention, road extras, warehousing, tax passed through, and the rest.
//                The same lines also group by carrier, lane and client, so the parts always add up.
//   Kraljic      each category sits on spend (share of approved spend) against supply risk. Risk is derived
//                from the facts first — how concentrated the category is in one carrier, how few carriers
//                serve it, and how much of it had no contract basis — and a person may override it with a
//                reason (`CATEGORY_RISK_SET`); the override, its author and its reason stay on the record.
//                The quadrant names the strategy: strategic, leverage, bottleneck, routine.
//   calendar     which lanes to tender when: rate cards running out (tender lead time by mode before the
//                card ends), open tenders by their due date, and lanes with spend but no card in force.
//   savings      negotiated against realised, per awarded tender lane. Negotiated is the awarded rate
//                against the baseline — the carrier's previous card on the lane where one exists, else the
//                average of the bids received, labelled as such — times the awarded volume for a year.
//                Realised is from invoices: base-freight spend per shipment on the lane after the award
//                against before it, times the shipments invoiced since. Mix changes can move it, and the
//                screen says so. Recoveries (#566) are money asked back after overbilling; they are shown
//                beside savings and never added to them.
import type { KernelEvent, ShipmentState } from './types';
import type { CardState } from './audit';
import { conv } from './audit';
import type { SpendLine } from './spend';
import { UNMATCHED } from './spend';
import type { RfqState } from './rfq';
import type { FamilyId } from './eventfamily';

const D = 864e5;

export type CategoryId =
  | 'ocean-freight'
  | 'air-freight'
  | 'road-freight'
  | 'rail-freight'
  | 'warehousing'
  | 'port-terminal'
  | 'demurrage-detention'
  | 'road-extras'
  | 'tax'
  | 'other';

export const CATEGORY_LABEL: Record<CategoryId, string> = {
  'ocean-freight': 'Ocean freight',
  'air-freight': 'Air freight',
  'road-freight': 'Road freight',
  'rail-freight': 'Rail freight',
  warehousing: 'Warehousing',
  'port-terminal': 'Port and terminal charges',
  'demurrage-detention': 'Demurrage and detention',
  'road-extras': 'Road extras (loading, stops, tolls)',
  tax: 'Tax passed through',
  other: 'Other and not matched',
};

/** Which sourcing category one approved spend line belongs to. Tax is not sourced; it is passed through. */
export function categoryOf(line: Pick<SpendLine, 'code' | 'mode'>): CategoryId {
  switch (line.code) {
    case 'TAX':
      return 'tax';
    case 'DEMURRAGE':
    case 'DETENTION':
    case 'STORAGE':
      return 'demurrage-detention';
    case 'THC':
    case 'DO':
    case 'DOC':
      return 'port-terminal';
    case 'LOADING':
    case 'UNLOADING':
    case 'STOP':
    case 'TOLL':
      return 'road-extras';
    case 'BASE':
    case 'FUEL':
      if (line.mode === 'ocean') return 'ocean-freight';
      if (line.mode === 'air') return 'air-freight';
      if (line.mode === 'road') return 'road-freight';
      if (line.mode === 'rail') return 'rail-freight';
      if (line.mode === 'warehouse') return 'warehousing';
      return 'other';
    default:
      return line.mode === 'warehouse' ? 'warehousing' : 'other';
  }
}

export type CategoryEvent = {
  type: 'CATEGORY_RISK_SET';
  category: CategoryId;
  /** 0..1 supply risk as judged by a person; null puts the derived risk back */
  risk: number | null;
  reason: string;
};

/** Security-pack family of each CategoryEvent event (proposal A): feature PRs edit this map, not pack.md. */
export const CATEGORY_EVENT_FAMILY: Record<CategoryEvent['type'], FamilyId> = {
  CATEGORY_RISK_SET: 'terms',
};

type Ev<T extends CategoryEvent['type']> = Extract<KernelEvent, { type: T }>;

export interface RiskOverride {
  risk: number;
  reason: string;
  by: string;
  at: number;
}

/** The latest reasoned override per category. An override without a reason, or outside 0..1, is ignored. */
export function projectCategoryRisk(events: KernelEvent[]): Map<CategoryId, RiskOverride> {
  const out = new Map<CategoryId, RiskOverride>();
  for (const e of events) {
    if (e.type !== 'CATEGORY_RISK_SET') continue;
    const x = e as Ev<'CATEGORY_RISK_SET'>;
    if (!(x.category in CATEGORY_LABEL) || !x.reason?.trim()) continue;
    if (x.risk === null) out.delete(x.category);
    else if (Number.isFinite(x.risk) && x.risk >= 0 && x.risk <= 1) out.set(x.category, { risk: x.risk, reason: x.reason.trim(), by: e.actor, at: e.recordedAt });
  }
  return out;
}

export type Quadrant = 'strategic' | 'leverage' | 'bottleneck' | 'routine';
export const QUADRANT_LABEL: Record<Quadrant, string> = {
  strategic: 'Strategic',
  leverage: 'Leverage',
  bottleneck: 'Bottleneck',
  routine: 'Routine',
};
export const QUADRANT_STRATEGY: Record<Quadrant, string> = {
  strategic: 'Partner and plan together: long agreements, joint forecasts, capacity reserved before peak. Price matters, but continuity matters more.',
  leverage: 'Use the volume: tender competitively, keep several carriers qualified, and let the market set the price.',
  bottleneck: 'Secure supply first: qualify a second source, hold buffer capacity, and do not let a small category stop a shipment.',
  routine: 'Automate and simplify: standard terms, catalogue rates, as few touches as possible.',
};

export interface CategoryRow {
  id: CategoryId;
  label: string;
  inr: number;
  share: number; // of approved spend, 0..1
  leakInr: number;
  lines: number;
  carriers: number;
  topCarrier: string;
  topCarrierShare: number; // 0..1 of the category
  lanes: number;
  clients: number;
  /** supply risk 0..1: the override where one stands, else derived (see riskParts) */
  risk: number;
  riskDerived: number;
  riskParts: { concentration: number; fewCarriers: number; leakage: number };
  override?: RiskOverride;
  quadrant: Quadrant;
  strategy: string;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/**
 * Categories with approved spend, largest first. Risk derived from the facts: half the weight on how much of
 * the category sits with its largest carrier, three tenths on how few carriers serve it (five or more is
 * plenty), two tenths on leakage (a third of the category leaking is the worst case). High spend for the
 * quadrant is at or above the median category's spend; high risk is 0.5 or more.
 */
export function categoryRows(lines: SpendLine[], ships: Map<string, ShipmentState>, overrides: Map<CategoryId, RiskOverride>): CategoryRow[] {
  const total = lines.reduce((a, l) => a + l.inr, 0);
  interface Acc {
    inr: number;
    leakInr: number;
    lines: number;
    byCarrier: Map<string, number>;
    lanes: Set<string>;
    clients: Set<string>;
  }
  const acc = new Map<CategoryId, Acc>();
  for (const l of lines) {
    const id = categoryOf(l);
    const a = acc.get(id) ?? { inr: 0, leakInr: 0, lines: 0, byCarrier: new Map(), lanes: new Set(), clients: new Set() };
    a.inr += l.inr;
    a.leakInr += l.leakInr;
    a.lines++;
    a.byCarrier.set(l.carrier, (a.byCarrier.get(l.carrier) ?? 0) + l.inr);
    if (l.lane !== UNMATCHED) a.lanes.add(l.lane);
    const client = l.sid ? ships.get(l.sid)?.plan.clientId : undefined;
    if (client) a.clients.add(client);
    acc.set(id, a);
  }
  const spends = [...acc.values()].map((a) => a.inr).sort((x, y) => x - y);
  const median = spends.length ? spends[Math.floor(spends.length / 2)] : 0;
  const rows: CategoryRow[] = [...acc.entries()].map(([id, a]) => {
    const top = [...a.byCarrier.entries()].sort((x, y) => y[1] - x[1])[0] ?? ['', 0];
    const topCarrierShare = a.inr > 0 ? top[1] / a.inr : 0;
    const riskParts = {
      concentration: clamp01(topCarrierShare),
      fewCarriers: clamp01(1 - Math.min(a.byCarrier.size, 5) / 5),
      leakage: a.inr > 0 ? clamp01((a.leakInr / a.inr) * 3) : 0,
    };
    const riskDerived = clamp01(0.5 * riskParts.concentration + 0.3 * riskParts.fewCarriers + 0.2 * riskParts.leakage);
    const override = overrides.get(id);
    const risk = override ? override.risk : riskDerived;
    const highSpend = a.inr >= median && a.inr > 0;
    const quadrant: Quadrant = highSpend ? (risk >= 0.5 ? 'strategic' : 'leverage') : risk >= 0.5 ? 'bottleneck' : 'routine';
    return {
      id,
      label: CATEGORY_LABEL[id],
      inr: a.inr,
      share: total > 0 ? a.inr / total : 0,
      leakInr: a.leakInr,
      lines: a.lines,
      carriers: a.byCarrier.size,
      topCarrier: top[0],
      topCarrierShare,
      lanes: a.lanes.size,
      clients: a.clients.size,
      risk,
      riskDerived,
      riskParts,
      override,
      quadrant,
      strategy: QUADRANT_STRATEGY[quadrant],
    };
  });
  return rows.sort((x, y) => y.inr - x.inr);
}

export type CategoryQueue = 'attention' | Quadrant | 'all';
/** The queues the categories table can be filtered to (#2086): needs attention is leakage or
 *  supply risk 0.5 or more (the high-risk line the quadrant already uses), the rest are one
 *  quadrant each, in the same facts each category row states. Filtering changes only what is shown. */
export function filterCategoryRows<T extends { quadrant: Quadrant; leakInr: number; risk: number }>(rows: readonly T[], queue: CategoryQueue): T[] {
  if (queue === 'all') return [...rows];
  if (queue === 'attention') return rows.filter((x) => x.leakInr > 0 || x.risk >= 0.5);
  return rows.filter((x) => x.quadrant === queue);
}

/** Approved spend by client, from the shipment each line matched; unmatched spend is its own row. */
export function spendByClient(lines: SpendLine[], ships: Map<string, ShipmentState>): { clientId: string; inr: number; share: number; lines: number }[] {
  const total = lines.reduce((a, l) => a + l.inr, 0);
  const m = new Map<string, { inr: number; lines: number }>();
  for (const l of lines) {
    const client = (l.sid ? ships.get(l.sid)?.plan.clientId : undefined) ?? UNMATCHED;
    const g = m.get(client) ?? { inr: 0, lines: 0 };
    g.inr += l.inr;
    g.lines++;
    m.set(client, g);
  }
  return [...m.entries()]
    .map(([clientId, g]) => ({ clientId, inr: g.inr, share: total > 0 ? g.inr / total : 0, lines: g.lines }))
    .sort((x, y) => y.inr - x.inr);
}

// ---------- the sourcing calendar ----------

/** Days before a card ends that its lane should be out to tender, by mode: an assumption, stated on screen. */
export const TENDER_LEAD_DAYS: Record<string, number> = { ocean: 60, air: 30, road: 45, rail: 45, warehouse: 90 };

export interface CalendarRow {
  key: string;
  lane: string; // 'from→to'
  mode: string;
  category: CategoryId;
  /** when the tender should start (or the open tender's due date) */
  tenderBy: number;
  cardEnds?: number;
  carriers: number; // carriers with a card on the lane, or bidding
  spendInr: number; // approved spend on the lane in the lines given
  status: 'overdue' | 'due-soon' | 'planned' | 'open-tender' | 'no-contract';
  note: string;
}

/** The queues the sourcing calendar can be filtered to (#1912): needs action now is a tender
 *  overdue or no contract in force, in the same status meanings each row already states; the
 *  rest are one status each. Filtering changes only what is shown. */
export type CalendarQueue = 'action' | 'due-soon' | 'open-tender' | 'planned' | 'all';
export function filterCalendarRows<T extends { status: CalendarRow['status'] }>(rows: readonly T[], queue: CalendarQueue): T[] {
  if (queue === 'all') return [...rows];
  if (queue === 'action') return rows.filter((x) => x.status === 'overdue' || x.status === 'no-contract');
  return rows.filter((x) => x.status === queue);
}

/**
 * Which lanes to tender when. A lane whose newest card ends within the horizon gets a tender-by date one lead
 * time before the card ends; an open tender stands in for its lanes; a lane with approved spend and no card in
 * force is tender now. Sorted by tender-by, soonest first.
 */
export function sourcingCalendar(cards: Iterable<CardState>, rfqs: Iterable<RfqState>, lines: SpendLine[], now: number, horizonDays = 270): CalendarRow[] {
  const spendByLane = new Map<string, number>();
  for (const l of lines) if (l.lane !== UNMATCHED) spendByLane.set(`${l.mode}|${l.lane}`, (spendByLane.get(`${l.mode}|${l.lane}`) ?? 0) + l.inr);
  const openLanes = new Map<string, RfqState>();
  for (const r of rfqs) if (r.status === 'open') for (const lane of r.lanes) openLanes.set(lane.key, r);

  interface LaneAcc {
    mode: string;
    from: string;
    to: string;
    ends: number; // latest card end on the lane
    carriers: Set<string>;
    inForce: boolean;
  }
  const lanes = new Map<string, LaneAcc>();
  for (const c of cards) {
    const key = `${c.mode}|${c.from}→${c.to}`;
    const a = lanes.get(key) ?? { mode: c.mode, from: c.from, to: c.to, ends: 0, carriers: new Set<string>(), inForce: false };
    a.ends = Math.max(a.ends, c.validTo);
    a.carriers.add(c.partyId);
    if (c.validFrom <= now && now <= c.validTo) a.inForce = true;
    lanes.set(key, a);
  }
  const catOfMode = (mode: string): CategoryId =>
    mode === 'ocean' ? 'ocean-freight' : mode === 'air' ? 'air-freight' : mode === 'road' ? 'road-freight' : mode === 'rail' ? 'rail-freight' : mode === 'warehouse' ? 'warehousing' : 'other';

  const out: CalendarRow[] = [];
  const seen = new Set<string>();
  for (const [key, a] of lanes) {
    const lane = `${a.from}→${a.to}`;
    const rfqKey = `${a.mode}|${a.from}|${a.to}`;
    const spendInr = spendByLane.get(key) ?? 0;
    seen.add(key);
    const open = openLanes.get(rfqKey);
    if (open) {
      out.push({
        key, lane, mode: a.mode, category: catOfMode(a.mode), tenderBy: open.dueAt, cardEnds: a.ends || undefined,
        carriers: new Set(open.bids.filter((b) => b.laneKey === rfqKey).map((b) => b.partyId)).size,
        spendInr, status: 'open-tender', note: `Tender “${open.title}” is open; bids due on this date.`,
      });
      continue;
    }
    if (!a.inForce && spendInr > 0) {
      out.push({
        key, lane, mode: a.mode, category: catOfMode(a.mode), tenderBy: now, cardEnds: a.ends || undefined,
        carriers: a.carriers.size, spendInr, status: 'no-contract',
        note: 'Approved spend on this lane, but no rate card in force: tender or contract it now.',
      });
      continue;
    }
    const lead = TENDER_LEAD_DAYS[a.mode] ?? 45;
    const tenderBy = a.ends - lead * D;
    if (a.ends > now + horizonDays * D) continue;
    out.push({
      key, lane, mode: a.mode, category: catOfMode(a.mode), tenderBy, cardEnds: a.ends,
      carriers: a.carriers.size, spendInr,
      status: tenderBy <= now ? 'overdue' : tenderBy <= now + 45 * D ? 'due-soon' : 'planned',
      note: `Newest card ends then; tender ${lead} days before it ends (${a.mode} lead time, an assumption).`,
    });
  }
  // lanes with spend, no card at all and no open tender
  for (const [key, spendInr] of spendByLane) {
    if (seen.has(key) || spendInr <= 0) continue;
    const [mode, lane] = [key.slice(0, key.indexOf('|')), key.slice(key.indexOf('|') + 1)];
    const [from, to] = lane.split('→');
    if (openLanes.has(`${mode}|${from}|${to}`)) continue;
    out.push({
      key, lane, mode, category: catOfMode(mode), tenderBy: now, carriers: 0, spendInr, status: 'no-contract',
      note: 'Approved spend on this lane, but no rate card at all: tender or contract it now.',
    });
  }
  // open tenders on lanes with no card yet
  for (const r of rfqs) {
    if (r.status !== 'open') continue;
    for (const lane of r.lanes) {
      const key = `${lane.mode}|${lane.from}→${lane.to}`;
      if (out.some((x) => x.key === key)) continue;
      out.push({
        key, lane: `${lane.from}→${lane.to}`, mode: lane.mode, category: catOfMode(lane.mode), tenderBy: r.dueAt,
        carriers: new Set(r.bids.filter((b) => b.laneKey === lane.key).map((b) => b.partyId)).size,
        spendInr: spendByLane.get(key) ?? 0, status: 'open-tender', note: `Tender “${r.title}” is open; bids due on this date.`,
      });
    }
  }
  return out.sort((x, y) => x.tenderBy - y.tenderBy || y.spendInr - x.spendInr);
}

// ---------- negotiated against realised savings ----------

export interface TenderSaving {
  rfqId: string;
  title: string;
  lane: string;
  mode: string;
  carrier: string;
  awardedAt: number;
  share: number;
  /** baseline rate per unit in INR and where it came from */
  baselineInr: number;
  baselineKind: 'previous-card' | 'bid-average';
  awardedInr: number; // awarded rate per unit in INR
  /** (baseline − awarded) × units × awarded monthly volume × 12 */
  negotiatedAnnualInr: number;
  /** from invoices: (base spend per shipment before − after) × shipments invoiced after; null with no shipments on a side */
  realisedInr: number | null;
  shipmentsBefore: number;
  shipmentsAfter: number;
  perShipmentBeforeInr: number | null;
  perShipmentAfterInr: number | null;
}

const cardBase = (base: Record<string, number>, equipment: string) => base[equipment] ?? base['*'] ?? null;

/**
 * One row per awarded tender lane share. The baseline is the winning carrier's previous card version on the
 * lane (the version the award replaced) where one exists, else the average of the bids received on the lane —
 * the row says which. Realised savings read only base-freight invoice lines on the lane, split at the award;
 * recoveries are not read here at all, so they can never be added in by accident.
 */
export function tenderSavings(rfqs: Iterable<RfqState>, cards: Map<string, CardState>, lines: SpendLine[]): TenderSaving[] {
  const out: TenderSaving[] = [];
  for (const r of rfqs) {
    if (r.status !== 'awarded' || !r.award) continue;
    const awardedAt = r.award.at;
    for (const a of r.award.awards) {
      const lane = r.lanes.find((l) => l.key === a.laneKey);
      const bid = r.bids.find((b) => b.id === a.bidId);
      if (!lane || !bid) continue;
      const awardedInr = conv(bid.rate, bid.ccy, 'INR');
      const card = cards.get(`rc:${a.partyId}:${lane.from}:${lane.to}`);
      const prior = (card?.versions ?? [])
        .filter((v) => v.publishedAt < awardedAt && cardBase(v.base, lane.equipment) != null)
        .sort((x, y) => y.publishedAt - x.publishedAt)[0];
      let baselineInr: number;
      let baselineKind: TenderSaving['baselineKind'];
      if (prior) {
        baselineInr = conv(cardBase(prior.base, lane.equipment)!, prior.ccy, 'INR');
        baselineKind = 'previous-card';
      } else {
        const laneBids = r.bids.filter((b) => b.laneKey === lane.key);
        baselineInr = laneBids.length ? laneBids.reduce((s, b) => s + conv(b.rate, b.ccy, 'INR'), 0) / laneBids.length : awardedInr;
        baselineKind = 'bid-average';
      }
      const negotiatedAnnualInr = (baselineInr - awardedInr) * lane.units * lane.volume * a.share * 12;
      const laneLabel = `${lane.from}→${lane.to}`;
      const base = lines.filter((l) => l.code === 'BASE' && l.lane === laneLabel && l.mode === lane.mode && l.sid);
      const before = base.filter((l) => l.date < awardedAt);
      const after = base.filter((l) => l.date >= awardedAt);
      const shipsBefore = new Set(before.map((l) => l.sid)).size;
      const shipsAfter = new Set(after.map((l) => l.sid)).size;
      const perBefore = shipsBefore ? before.reduce((s, l) => s + l.inr, 0) / shipsBefore : null;
      const perAfter = shipsAfter ? after.reduce((s, l) => s + l.inr, 0) / shipsAfter : null;
      out.push({
        rfqId: r.id,
        title: r.title,
        lane: laneLabel,
        mode: lane.mode,
        carrier: a.partyId,
        awardedAt,
        share: a.share,
        baselineInr,
        baselineKind,
        awardedInr,
        negotiatedAnnualInr,
        realisedInr: perBefore != null && perAfter != null ? (perBefore - perAfter) * shipsAfter : null,
        shipmentsBefore: shipsBefore,
        shipmentsAfter: shipsAfter,
        perShipmentBeforeInr: perBefore,
        perShipmentAfterInr: perAfter,
      });
    }
  }
  return out.sort((x, y) => y.awardedAt - x.awardedAt || y.negotiatedAnnualInr - x.negotiatedAnnualInr);
}
