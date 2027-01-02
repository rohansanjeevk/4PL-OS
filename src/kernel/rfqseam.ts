// Lane-tender seam (#2123): the tender types, the projection, the award checks and the rate
// cards an approved award publishes, read by the kernel on every screen. The ranking, the
// carrier performance, the practice bids and the sheet reader stay in kernel/rfq.ts, which
// loads with the tender screens. Moved word for word from rfq.ts; rfq.ts re-exports these.
import type { Mode } from './types';
import type { CardState, RateCard } from './audit';
import type { Ccy } from './orders';
import type { KernelEvent } from './types';
import { PARTY } from './ref';
import type { FamilyId } from './eventfamily';

const D = 864e5;
/** below this many delivered legs on a lane, a carrier's lateness is taken from all its legs in the mode */
export const LANE_MIN_LEGS = 8;
export const DEFAULT_MAX_SHARE = 0.7;

export interface RfqLane {
  key: string; // mode|from|to
  mode: Mode;
  from: string;
  to: string;
  volume: number; // shipments per month on offer
  units: number; // units per shipment, in the basis below
  basis: RateCard['basis'];
  equipment: string; // e.g. 40HC; '*' for any
  /** typical weight of a shipment on the lane, kg, for the emissions estimate (#101) */
  weightKg?: number;
}
export interface Rfq {
  id: string;
  title: string;
  lanes: RfqLane[];
  dueAt: number;
  lateCostPerDayInr: number; // the cost of a day late, an assumption unless the note says otherwise
  maxShare: number; // 0..1, most of a lane's volume any one carrier may win
  note?: string;
}
export interface Bid {
  id: string;
  rfqId: string;
  partyId: string;
  laneKey: string;
  ccy: Ccy;
  rate: number; // per unit
  capacity: number; // shipments per month
  transitDays?: number;
  validTo: number;
  via: 'manual' | 'sheet' | 'sample';
  note?: string;
}
export interface Award {
  laneKey: string;
  partyId: string;
  bidId: string;
  share: number; // 0..1 of the lane's volume
}
export interface CounterLimits {
  stepPct: number;
  maxPct: number;
}
export const DEFAULT_COUNTER: CounterLimits = { stepPct: 2, maxPct: 5 };
export const validCounter = (v: CounterLimits) =>
  !!v && Number.isFinite(v.stepPct) && Number.isFinite(v.maxPct) && v.stepPct >= 0 && v.stepPct <= v.maxPct && v.maxPct < 100;

export type RfqEvent =
  | { type: 'RFQ_COUNTER_LIMITS_SET'; rfqId: string; limits: CounterLimits }
  | { type: 'RFQ_OPENED'; rfq: Rfq }
  | { type: 'RFQ_BID'; bid: Bid }
  | { type: 'RFQ_BID_WITHDRAWN'; rfqId: string; bidId: string }
  | { type: 'RFQ_AWARDED'; rfqId: string; awards: Award[]; note?: string }
  | { type: 'RFQ_CANCELLED'; rfqId: string; reason: string };

/** Security-pack family of each RfqEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const RFQ_EVENT_FAMILY: Record<RfqEvent['type'], FamilyId> = {
  RFQ_COUNTER_LIMITS_SET: 'quotes',
  RFQ_OPENED: 'quotes',
  RFQ_BID: 'quotes',
  RFQ_BID_WITHDRAWN: 'quotes',
  RFQ_AWARDED: 'quotes',
  RFQ_CANCELLED: 'quotes',
};

type Ev<T extends RfqEvent['type']> = Extract<KernelEvent, { type: T }>;

export interface BidState extends Bid {
  by: string;
  at: number;
  revisions: number;
}
export interface RfqState extends Rfq {
  counterLimits?: CounterLimits;
  openedBy: string;
  openedAt: number;
  bids: BidState[]; // the latest bid per carrier and lane
  status: 'open' | 'awarded' | 'cancelled';
  award?: { awards: Award[]; by: string; at: number; note?: string };
  cancelled?: { by: string; at: number; reason: string };
}

export type TenderQueue = 'all' | 'open' | 'uncovered' | 'dueSoonUncovered' | 'finished';
/** One queue at a time (#1846): uncovered and due-soon mean what the lane-tender summary counts. */
export function filterTenders<T extends Pick<RfqState, 'status' | 'dueAt' | 'lanes' | 'bids'>>(tenders: readonly T[], queue: TenderQueue, now: number): T[] {
  const uncovered = (t: T) => t.status === 'open' && t.lanes.some((l) => !t.bids.some((b) => b.laneKey === l.key));
  if (queue === 'open') return tenders.filter((t) => t.status === 'open');
  if (queue === 'uncovered') return tenders.filter(uncovered);
  if (queue === 'dueSoonUncovered') return Number.isFinite(now) ? tenders.filter((t) => uncovered(t) && t.dueAt >= now && t.dueAt - now <= 7 * D) : [];
  if (queue === 'finished') return tenders.filter((t) => t.status !== 'open');
  return [...tenders];
}

export const laneKey = (mode: Mode, from: string, to: string) => `${mode}|${from}|${to}`;
export const bidId = (rfqId: string, partyId: string, lk: string, at: number) => `bid:${rfqId}:${partyId}:${lk}:${at}`;

export function projectRfqs(events: KernelEvent[]): Map<string, RfqState> {
  const out = new Map<string, RfqState>();
  for (const e of events) {
    switch (e.type) {
      case 'RFQ_OPENED': {
        const r = (e as Ev<'RFQ_OPENED'>).rfq;
        if (!out.has(r.id)) out.set(r.id, { ...r, counterLimits: undefined, openedBy: e.actor, openedAt: e.recordedAt, bids: [], status: 'open' });
        break;
      }
      case 'RFQ_COUNTER_LIMITS_SET': {
        const r = out.get(e.rfqId);
        if (r?.status === 'open' && validCounter(e.limits)) r.counterLimits = { ...e.limits };
        break;
      }
      case 'RFQ_BID': {
        const b = (e as Ev<'RFQ_BID'>).bid;
        const r = out.get(b.rfqId);
        if (!r || r.status !== 'open' || !r.lanes.some((l) => l.key === b.laneKey)) break;
        const i = r.bids.findIndex((x) => x.partyId === b.partyId && x.laneKey === b.laneKey);
        const st: BidState = { ...b, by: e.actor, at: e.recordedAt, revisions: i >= 0 ? r.bids[i].revisions + 1 : 0 };
        if (i >= 0) r.bids[i] = st;
        else r.bids.push(st);
        break;
      }
      case 'RFQ_BID_WITHDRAWN': {
        const x = e as Ev<'RFQ_BID_WITHDRAWN'>;
        const r = out.get(x.rfqId);
        if (r && r.status === 'open') r.bids = r.bids.filter((b) => b.id !== x.bidId);
        break;
      }
      case 'RFQ_AWARDED': {
        const x = e as Ev<'RFQ_AWARDED'>;
        const r = out.get(x.rfqId);
        // an award that fails the checks is ignored, whoever wrote it
        if (r && r.status === 'open' && !awardErrors(r, x.awards).length) Object.assign(r, { status: 'awarded', award: { awards: x.awards, by: e.actor, at: e.recordedAt, note: x.note } });
        break;
      }
      case 'RFQ_CANCELLED': {
        const x = e as Ev<'RFQ_CANCELLED'>;
        const r = out.get(x.rfqId);
        if (r && r.status === 'open') Object.assign(r, { status: 'cancelled', cancelled: { by: e.actor, at: e.recordedAt, reason: x.reason } });
        break;
      }
    }
  }
  return out;
}

/** Checks an award against the tender, in code. Empty when the award may be approved. */
export function awardErrors(r: Pick<RfqState, 'lanes' | 'bids' | 'status'>, awards: Award[]): string[] {
  const err: string[] = [];
  if (r.status !== 'open') err.push('This tender is no longer open.');
  if (!awards.length) err.push('Nothing is awarded.');
  const lanes = new Map(r.lanes.map((l) => [l.key, l]));
  const sum = new Map<string, number>();
  for (const a of awards) {
    const lane = lanes.get(a.laneKey);
    const bid = r.bids.find((b) => b.id === a.bidId);
    if (!lane) {
      err.push(`${a.laneKey} is not a lane in this tender.`);
      continue;
    }
    if (!bid || bid.laneKey !== a.laneKey || bid.partyId !== a.partyId) {
      err.push(`${PARTY[a.partyId]?.name ?? a.partyId} has no bid on ${laneLabel(lane)}.`);
      continue;
    }
    if (!(a.share > 0) || a.share > 1) err.push(`${PARTY[a.partyId]?.name ?? a.partyId} on ${laneLabel(lane)}: the share must be above 0 and at most 100%.`);
    const shipments = a.share * lane.volume;
    // shares are stored to 4 decimals, so allow the rounding: a hundredth of a shipment, 0.05% of the volume
    if (shipments > bid.capacity + 0.01) err.push(`${PARTY[a.partyId]?.name ?? a.partyId} on ${laneLabel(lane)}: ${fmt(shipments)} shipments a month is more than the ${fmt(bid.capacity)} it offered.`);
    sum.set(a.laneKey, (sum.get(a.laneKey) ?? 0) + a.share);
  }
  for (const [k, s] of sum) if (s > 1.0005) err.push(`${laneLabel(lanes.get(k)!)}: the shares add up to ${Math.round(s * 100)}%, more than the volume.`);
  return err;
}
const fmt = (v: number) => (Math.round(v * 10) / 10).toString();
export const laneLabel = (l: Pick<RfqLane, 'from' | 'to'>) => `${l.from} → ${l.to}`;

/** The rate cards an approved award publishes: one per winning bid, the next version of the carrier's card on the lane. */
export function cardsFor(r: Pick<RfqState, 'title' | 'lanes' | 'bids'>, awards: Award[], cards: Map<string, CardState>, at: number): RateCard[] {
  const out: RateCard[] = [];
  for (const a of awards) {
    const lane = r.lanes.find((l) => l.key === a.laneKey);
    const bid = r.bids.find((b) => b.id === a.bidId);
    if (!lane || !bid) continue;
    const id = `rc:${bid.partyId}:${lane.from}:${lane.to}`;
    const prev = cards.get(id);
    out.push({
      ...(prev ? { charges: prev.charges, demurrage: prev.demurrage, containerTerms: prev.containerTerms, detention: prev.detention, storage: prev.storage } : { charges: [] }),
      id,
      version: (prev?.version ?? 0) + 1,
      partyId: bid.partyId,
      from: lane.from,
      to: lane.to,
      mode: lane.mode,
      ccy: bid.ccy,
      basis: lane.basis,
      base: { [lane.equipment]: bid.rate },
      validFrom: at,
      validTo: bid.validTo,
      source: `Tender: ${r.title}`,
    });
  }
  return out;
}

