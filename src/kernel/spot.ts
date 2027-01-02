// Spot capacity pool (#189): a spot load leg is offered to a pool of carriers at once, with a closing
// time, instead of tendered one carrier at a time down the waterfall (kernel/orders.ts).
//
// Carriers bid a price for the leg. Bids are entered by hand from the carrier's reply, generated as
// practice bids in the sandbox, or submitted by the carrier itself through a practice link in the
// sandbox (SPOT_CARRIER_LINK_SET, token after the # as the driver, supplier and dock links do), seeing
// only its own invitation. A real carrier route or sign-in needs server and database rules (#12). Each bid is ranked
// on cost, the carrier's on-time record (the scorecard in orders.ts, one definition) and the leg's
// estimated emissions with that carrier (kernel/carbon.ts, an estimate). A carrier blocked for a lapsed
// document (#130) is kept out of the pool, cannot bid and cannot be awarded.
//
// Awarding spends money, so it follows rule 4: the admin-set award limit starts at zero, and only an
// award at or under it (and under the offer's ceiling, when one is set) is within limits. An admin awards
// either way from the screen; awarding alone, with nobody looking, belongs to the scheduled worker and is
// not built here. The award itself is recorded here, and the screen then writes the usual TENDER_SENT at
// the bid rate and its acceptance, so booking, cost and scorecards read the leg as covered exactly as a
// waterfall tender leaves it. Counter-offers are drafts within admin limits for a person to send; nothing
// is sent from here.
import type { KernelEvent } from './types';
import { dateFormat } from './intl';
import { quoteCo2 } from './carbon';
import { toInr, type Ccy, type LoadState, type Ranked, type Scorecard } from './orders';
import { DEFAULT_COUNTER, validCounter, type CounterLimits } from './rfqseam';
import { counterRate } from './tenderanalysis';
import { LOC, PARTY } from './ref';
import { hash, rng } from './ids';
import type { FamilyId } from './eventfamily';

export interface SpotOffer {
  id: string;
  loadId: string;
  legSeq: number;
  /** the carriers asked, in the order they ranked when the offer was made */
  partyIds: string[];
  closesAt: number;
  /** the most the team will pay for this leg, in rupees; bids above it cannot be awarded within limits */
  ceilingInr?: number;
  note?: string;
}

export interface SpotBid {
  id: string;
  offerId: string;
  partyId: string;
  rate: number;
  ccy: Ccy;
  rateInr: number;
  /** 'manual': entered from the carrier’s reply. 'sample': practice data. 'link': the carrier’s own practice-link bid, sandbox only */
  via: 'manual' | 'sample' | 'link';
  note?: string;
  /** An outside agent whose mandate was withdrawn (#1490): the bid cannot be
   *  awarded. Bids written before this field carried the words in the note;
   *  those still read (bidMandateWithdrawn). */
  mandateWithdrawn?: true;
}

export interface SpotLimits {
  /** an award at or under this many rupees is within limits; starts at zero, so nothing is (rule 4) */
  maxAwardInr: number;
  counter: CounterLimits;
}
export const DEFAULT_SPOT_LIMITS: SpotLimits = { maxAwardInr: 0, counter: DEFAULT_COUNTER };
export const validSpotLimits = (v: SpotLimits) =>
  !!v && Number.isFinite(v.maxAwardInr) && v.maxAwardInr >= 0 && validCounter(v.counter);

export type SpotEvent =
  | { type: 'SPOT_OFFERED'; offer: SpotOffer }
  | { type: 'SPOT_BID'; bid: SpotBid }
  | { type: 'SPOT_BID_WITHDRAWN'; offerId: string; bidId: string }
  | { type: 'SPOT_AWARDED'; offerId: string; bidId: string; partyId: string; rateInr: number }
  | { type: 'SPOT_CANCELLED'; offerId: string; reason: string }
  | { type: 'SPOT_LIMITS_SET'; limits: SpotLimits }
  | { type: 'SPOT_CARRIER_LINK_SET'; linkId: string; offerId: string; partyId: string; expiresAt: number; simulated: true };

/** Security-pack family of each SpotEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const SPOT_EVENT_FAMILY: Record<SpotEvent['type'], FamilyId> = {
  SPOT_OFFERED: 'orders',
  SPOT_BID: 'orders',
  SPOT_BID_WITHDRAWN: 'orders',
  SPOT_AWARDED: 'orders',
  SPOT_CANCELLED: 'orders',
  SPOT_LIMITS_SET: 'orders',
  SPOT_CARRIER_LINK_SET: 'orders',
};

type Ev<T extends SpotEvent['type']> = Extract<KernelEvent, { type: T }>;

export interface SpotBidState extends SpotBid {
  by: string;
  at: number;
  revisions: number;
}
export interface SpotOfferState extends SpotOffer {
  openedBy: string;
  openedAt: number;
  bids: SpotBidState[]; // the latest bid per carrier
  status: 'open' | 'awarded' | 'cancelled';
  award?: { bidId: string; partyId: string; rateInr: number; withinLimit: boolean; by: string; at: number };
  cancelled?: { by: string; at: number; reason: string };
}

export interface SpotCarrierLink { linkId: string; offerId: string; partyId: string; expiresAt: number; simulated: true }
export interface SpotState { offers: Map<string, SpotOfferState>; limits: SpotLimits; links: Map<string, SpotCarrierLink> }

export const spotOfferId = (loadId: string, legSeq: number, at: number) => `spot_${hash(`${loadId}:${legSeq}:${at}`).slice(0, 10)}`;
export const isClosed = (o: Pick<SpotOffer, 'closesAt'>, now: number) => now > o.closesAt;

/** The queues the Spot loads list can be filtered to (#1844). “Closing, no bid” uses the same meaning as
 *  the spot summary: open, no bid recorded yet, closing within 4 hours and not already closed. */
export type SpotQueue = 'all' | 'open' | 'closingNoBid' | 'finished';
export function filterSpotOffers<T extends { status: SpotOfferState['status']; closesAt: number; bids: readonly unknown[] }>(offers: readonly T[], queue: SpotQueue, now: number): T[] {
  if (queue === 'all') return [...offers];
  if (queue === 'open') return offers.filter((o) => o.status === 'open');
  if (queue === 'finished') return offers.filter((o) => o.status !== 'open');
  return Number.isFinite(now) ? offers.filter((o) => o.status === 'open' && o.bids.length === 0 && o.closesAt >= now && o.closesAt - now <= 4 * 3600_000) : [];
}

const name = (partyId: string) => PARTY[partyId]?.name ?? partyId;

/** Whether a bid came from an outside agent whose mandate was withdrawn:
 *  the field (#1490), or the words older bids carried in their note. */
export const bidMandateWithdrawn = (b: Pick<SpotBid, 'mandateWithdrawn' | 'note'>) =>
  b.mandateWithdrawn === true || !!b.note?.includes('mandate withdrawn');
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Whether an award at this price is within the admin's limit and the offer's ceiling. */
export const withinLimit = (o: Pick<SpotOffer, 'ceilingInr'>, rateInr: number, limits: SpotLimits) =>
  limits.maxAwardInr > 0 && rateInr <= limits.maxAwardInr && (o.ceilingInr == null || rateInr <= o.ceilingInr);

export function projectSpot(events: KernelEvent[]): SpotState {
  const offers = new Map<string, SpotOfferState>();
  const links = new Map<string, SpotCarrierLink>();
  let limits: SpotLimits = DEFAULT_SPOT_LIMITS;
  for (const e of events) {
    switch (e.type) {
      case 'SPOT_LIMITS_SET': {
        const v = (e as Ev<'SPOT_LIMITS_SET'>).limits;
        if (validSpotLimits(v)) limits = { maxAwardInr: v.maxAwardInr, counter: { ...v.counter } };
        break;
      }
      case 'SPOT_OFFERED': {
        const o = (e as Ev<'SPOT_OFFERED'>).offer;
        if (!o?.id || offers.has(o.id) || !o.loadId || !(o.legSeq >= 1)) break;
        const partyIds = [...new Set((o.partyIds ?? []).filter((p) => typeof p === 'string' && p))];
        if (partyIds.length < 2 || !finite(o.closesAt) || o.closesAt <= e.recordedAt) break;
        if (o.ceilingInr != null && !(finite(o.ceilingInr) && o.ceilingInr > 0)) break;
        offers.set(o.id, { ...o, partyIds, openedBy: e.actor, openedAt: e.recordedAt, bids: [], status: 'open' });
        break;
      }
      case 'SPOT_BID': {
        const b = (e as Ev<'SPOT_BID'>).bid;
        const o = b && offers.get(b.offerId);
        // a bid counts only from a carrier in the pool, at a real price, recorded by the closing time
        if (!o || o.status !== 'open' || !o.partyIds.includes(b.partyId)) break;
        if (!(finite(b.rate) && b.rate > 0 && finite(b.rateInr) && b.rateInr > 0) || e.recordedAt > o.closesAt) break;
        if (b.via === 'link') { const l = links.get(spotCarrierLinkId(b.offerId, b.partyId)); if (!l || e.recordedAt > l.expiresAt) break; }
        const i = o.bids.findIndex((x) => x.partyId === b.partyId);
        const st: SpotBidState = { ...b, by: e.actor, at: e.recordedAt, revisions: i >= 0 ? o.bids[i].revisions + 1 : 0 };
        if (i >= 0) o.bids[i] = st;
        else o.bids.push(st);
        break;
      }
      case 'SPOT_CARRIER_LINK_SET': {
        const x = e as Ev<'SPOT_CARRIER_LINK_SET'>;
        const o = offers.get(x.offerId);
        if (!o || o.status !== 'open' || !o.partyIds.includes(x.partyId) || x.simulated !== true) break;
        if (x.linkId !== spotCarrierLinkId(x.offerId, x.partyId) || links.has(x.linkId) || !finite(x.expiresAt) || x.expiresAt > o.closesAt || x.expiresAt <= e.recordedAt) break;
        links.set(x.linkId, { linkId: x.linkId, offerId: x.offerId, partyId: x.partyId, expiresAt: x.expiresAt, simulated: true });
        break;
      }
      case 'SPOT_BID_WITHDRAWN': {
        const x = e as Ev<'SPOT_BID_WITHDRAWN'>;
        const o = offers.get(x.offerId);
        if (o && o.status === 'open') o.bids = o.bids.filter((b) => b.id !== x.bidId);
        break;
      }
      case 'SPOT_AWARDED': {
        const x = e as Ev<'SPOT_AWARDED'>;
        const o = offers.get(x.offerId);
        const bid = o?.bids.find((b) => b.id === x.bidId);
        // an award that does not match a bid on an open offer is ignored, whoever wrote it
        if (!o || o.status !== 'open' || !bid || bid.partyId !== x.partyId || Math.abs(bid.rateInr - x.rateInr) > 1) break;
        if (bidMandateWithdrawn(bid)) break; // an outside agent whose mandate was withdrawn cannot be awarded (#1468, #1490)
        o.status = 'awarded';
        o.award = { bidId: bid.id, partyId: bid.partyId, rateInr: bid.rateInr, withinLimit: withinLimit(o, bid.rateInr, limits), by: e.actor, at: e.recordedAt };
        break;
      }
      case 'SPOT_CANCELLED': {
        const x = e as Ev<'SPOT_CANCELLED'>;
        const o = offers.get(x.offerId);
        if (o && o.status === 'open') Object.assign(o, { status: 'cancelled' as const, cancelled: { by: e.actor, at: e.recordedAt, reason: String(x.reason ?? '').slice(0, 300) } });
        break;
      }
    }
  }
  return { offers, limits, links };
}

/** Checks an offer before it is written. Empty when it may go out. `blocked` is the lapsed-document set (#130). */
export function offerErrors(o: SpotOffer, load: LoadState | undefined, offers: Iterable<SpotOfferState>, blocked: { has: (partyId: string) => boolean }, now: number): string[] {
  const err: string[] = [];
  if (!load) return ['That load is no longer there.'];
  if (load.status === 'Booked' || load.status === 'Cancelled') err.push(`${load.ref} is ${load.status.toLowerCase()}, so its legs cannot be offered.`);
  const leg = load.legs.find((l) => l.seq === o.legSeq);
  if (!leg) err.push(`${load.ref} has no leg ${o.legSeq}.`);
  else if (leg.accepted) err.push(`Leg ${o.legSeq} of ${load.ref} is already covered by ${name(leg.accepted.partyId)}.`);
  else if (leg.live) err.push(`Leg ${o.legSeq} of ${load.ref} already has a tender out to ${name(leg.live.partyId)}; withdraw it or let it expire before offering the leg to a pool.`);
  const pool = [...new Set(o.partyIds)];
  if (pool.length < 2) err.push('Ask at least two carriers, or tender the leg to one carrier as usual.');
  for (const p of pool) if (blocked.has(p)) err.push(`${name(p)} is blocked for a lapsed document and cannot be asked.`);
  if (!(o.closesAt > now)) err.push('The closing time has already passed.');
  if (o.ceilingInr != null && !(o.ceilingInr > 0)) err.push('The ceiling must be above zero, or left blank.');
  for (const x of offers) if (x.status === 'open' && x.loadId === o.loadId && x.legSeq === o.legSeq && x.id !== o.id) err.push(`Leg ${o.legSeq} of ${load.ref} already has a spot offer open; award or cancel it first.`);
  return err;
}

/** Checks a bid before it is written. Empty when it may be recorded. */
export function bidErrors(o: SpotOfferState, bid: Pick<SpotBid, 'partyId' | 'rate' | 'rateInr'>, blocked: { has: (partyId: string) => boolean }, now: number): string[] {
  const err: string[] = [];
  if (o.status !== 'open') err.push('This offer is no longer open.');
  else if (isClosed(o, now)) err.push('Bidding has closed on this offer, so a late bid is not recorded.');
  if (!o.partyIds.includes(bid.partyId)) err.push(`${name(bid.partyId)} was not asked on this offer.`);
  if (blocked.has(bid.partyId)) err.push(`${name(bid.partyId)} is blocked for a lapsed document and cannot bid.`);
  if (!(bid.rate > 0) || !(bid.rateInr > 0)) err.push('Enter the bid rate the carrier quoted.');
  return err;
}

/** Checks an award before it is written. Empty when an admin may award it. */
export function spotAwardErrors(o: SpotOfferState, bidId: string, blocked: { has: (partyId: string) => boolean }): string[] {
  const err: string[] = [];
  if (o.status !== 'open') err.push('This offer is no longer open.');
  const bid = o.bids.find((b) => b.id === bidId);
  if (!bid) err.push('That bid is no longer on this offer.');
  else if (blocked.has(bid.partyId)) err.push(`${name(bid.partyId)} is blocked for a lapsed document and cannot be awarded the leg.`);
  else if (bidMandateWithdrawn(bid)) err.push('That bid came from an outside agent whose mandate was withdrawn, so it cannot be awarded.');
  return err;
}

// ---------- carrier practice link (sandbox only) ----------
/** A carrier link’s deterministic id. Practice only: a real link’s token is minted and checked by a
 *  server route with a database rule (#12, the code session’s part), never derived in the page. */
export const spotCarrierLinkId = (offerId: string, partyId: string) => `spotlink-${offerId}-${partyId}`;
/** The page a carrier opens; the token goes after the # so it never reaches a server log. */
export const spotCarrierLinkUrl = (origin: string, linkId: string) => `${origin.replace(/\/+$/, '')}/spot.html#t=${linkId}`;

/** Offer one carrier in the pool its practice bidding link, expiring at the close. Payload for record(). */
export function spotCarrierLinkFor(o: SpotOfferState, partyId: string, simulated?: boolean): SpotEvent {
  if (!simulated) throw new Error('Carrier bidding links here are practice only; a real link needs the carrier route and sign-in (#12).');
  if (o.status !== 'open') throw new Error('This offer is no longer open.');
  if (!o.partyIds.includes(partyId)) throw new Error(`${name(partyId)} was not asked on this offer.`);
  return { type: 'SPOT_CARRIER_LINK_SET', linkId: spotCarrierLinkId(o.id, partyId), offerId: o.id, partyId, expiresAt: o.closesAt, simulated: true };
}

/** What the carrier opening its link sees: only its own invitation — the lane, the dates and the closing
 *  time. Never the ceiling, another carrier’s bid, revenue or margin (rule 11). Null for an unknown link. */
export function carrierInvitation(st: SpotState, linkId: string, load: LoadState | undefined) {
  const link = st.links.get(linkId);
  const o = link && st.offers.get(link.offerId);
  const leg = load?.legs.find((l) => l.seq === o?.legSeq);
  if (!link || !o || !load || !leg || load.id !== o.loadId) return null;
  const own = o.bids.find((b) => b.partyId === link.partyId);
  return {
    linkId, simulated: true as const, carrier: name(link.partyId), loadRef: load.ref, legSeq: o.legSeq,
    mode: leg.mode, from: LOC[leg.from]?.name ?? leg.from, to: LOC[leg.to]?.name ?? leg.to,
    startAt: load.startAt, requiredAt: load.requiredAt, closesAt: o.closesAt, status: o.status,
    ownBid: own ? { rate: own.rate, ccy: own.ccy } : undefined,
  };
}

/** A bid submitted through a carrier’s practice link. Payload for record(); refused with the reason when
 *  the link is unknown or expired, bidding has closed, or the carrier is blocked. It joins the ranking
 *  like any other bid. */
export function linkBid(st: SpotState, linkId: string, rate: number, ccy: Ccy, blocked: { has: (partyId: string) => boolean }, now: number): SpotEvent {
  const link = st.links.get(linkId);
  if (!link) throw new Error('That bidding link is not recognised.');
  if (now > link.expiresAt) throw new Error('That bidding link has expired, so the bid is not recorded.');
  const o = st.offers.get(link.offerId);
  if (!o) throw new Error('That offer is no longer there.');
  const bid: SpotBid = { id: `sbid_${o.id}_${link.partyId}_link`, offerId: o.id, partyId: link.partyId, rate, ccy, rateInr: Math.round(toInr(rate, ccy)), via: 'link' };
  const errs = bidErrors(o, bid, blocked, now);
  if (errs.length) throw new Error(errs.join(' '));
  return { type: 'SPOT_BID', bid };
}

// ---------- ranking ----------
export const SPOT_WEIGHTS = { cost: 0.5, onTime: 0.3, carbon: 0.2 };
const PRIOR_ON_TIME = 0.82; // the scorecard's prior for a carrier with no delivered legs (orders.ts)

export interface SpotRanked {
  bid: SpotBidState;
  rank: number;
  score: number;
  costScore: number;
  onTimePct: number;
  legsSeen: number;
  /** estimated emissions of this leg with this carrier, kg CO2e */
  co2Kg: number;
  carbonScore: number;
}

/** Bids ranked on cost, on-time record and estimated carbon. The cheapest bid does not win on price alone. */
export function rankSpotBids(o: SpotOfferState, load: LoadState, cards: Map<string, Scorecard>): SpotRanked[] {
  const leg = load.legs.find((l) => l.seq === o.legSeq);
  if (!leg || !o.bids.length) return [];
  const rows = o.bids.map((bid) => {
    const sc = cards.get(bid.partyId);
    return { bid, onTimePct: sc?.onTimePct ?? PRIOR_ON_TIME, legsSeen: sc?.legs ?? 0, co2Kg: quoteCo2(bid.partyId, leg.mode, leg.from, leg.to, load.weightKg).kg };
  });
  const minRate = Math.min(...rows.map((r) => r.bid.rateInr));
  const positive = rows.map((r) => r.co2Kg).filter((v) => v > 0);
  const minCo2 = positive.length ? Math.min(...positive) : 0;
  const total = SPOT_WEIGHTS.cost + SPOT_WEIGHTS.onTime + SPOT_WEIGHTS.carbon;
  return rows
    .map((r) => {
      const costScore = minRate / r.bid.rateInr;
      const carbonScore = r.co2Kg > 0 && minCo2 > 0 ? minCo2 / r.co2Kg : 1;
      const score = (SPOT_WEIGHTS.cost * costScore + SPOT_WEIGHTS.onTime * r.onTimePct + SPOT_WEIGHTS.carbon * carbonScore) / total;
      return { ...r, rank: 0, score, costScore, carbonScore };
    })
    .sort((a, b) => b.score - a.score || a.bid.rateInr - b.bid.rateInr || a.bid.partyId.localeCompare(b.bid.partyId))
    .map((r, i) => ({ ...r, rank: i + 1 }));
}

export interface AwardDecision {
  kind: 'wait' | 'person' | 'within-limit';
  bid?: SpotBidState;
  reason: string;
}

/** What may happen next on an offer: wait for the close, a person decides, or the top bid is within the
 *  admin's limit and may be awarded without further approval. Nothing here awards anything by itself. */
export function awardDecision(o: SpotOfferState, ranked: SpotRanked[], limits: SpotLimits, blocked: { has: (partyId: string) => boolean }, now: number): AwardDecision {
  if (o.status !== 'open') return { kind: 'person', reason: o.status === 'awarded' ? 'Awarded.' : 'Cancelled.' };
  const top = ranked[0];
  if (!top) return { kind: 'wait', reason: isClosed(o, now) ? 'Bidding closed with no bids. Offer the leg again or tender it as usual.' : 'No bids yet.' };
  if (!isClosed(o, now)) return { kind: 'wait', bid: top.bid, reason: 'Bidding is still open, so a better bid may come. A person may award early.' };
  if (blocked.has(top.bid.partyId)) return { kind: 'person', bid: top.bid, reason: `${name(top.bid.partyId)} leads but is blocked for a lapsed document, so a person must choose.` };
  if (limits.maxAwardInr <= 0) return { kind: 'person', bid: top.bid, reason: 'No award limit is set (it starts at zero), so a person awards.' };
  if (top.bid.rateInr > limits.maxAwardInr) return { kind: 'person', bid: top.bid, reason: `The leading bid is above the award limit of ₹${limits.maxAwardInr.toLocaleString('en-IN')}, so a person awards.` };
  if (o.ceilingInr != null && top.bid.rateInr > o.ceilingInr) return { kind: 'person', bid: top.bid, reason: `The leading bid is above this offer's ceiling of ₹${o.ceilingInr.toLocaleString('en-IN')}, so a person awards.` };
  return { kind: 'within-limit', bid: top.bid, reason: `Bidding has closed and the leading bid is within the award limit of ₹${limits.maxAwardInr.toLocaleString('en-IN')}.` };
}

/** A counter-offer draft within the admin's limits, for a person to send. Null when the limits allow none. */
export function counterDraft(o: SpotOfferState, bid: SpotBidState, limits: SpotLimits, ctx: { loadRef: string; from: string; to: string }): string | null {
  const rate = counterRate(bid.rate, limits.counter);
  if (rate == null) return null;
  const closes = dateFormat('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(o.closesAt);
  return `Hello ${name(bid.partyId)}, thank you for bidding ${bid.ccy} ${bid.rate.toLocaleString('en-IN')} for ${ctx.loadRef} (${LOC[ctx.from]?.name ?? ctx.from} to ${LOC[ctx.to]?.name ?? ctx.to}). Could you do ${bid.ccy} ${rate.toLocaleString('en-IN')} for this leg? Bidding closes ${closes}. Please confirm the revised rate and that the vehicle is available.`;
}

/** Practice bids for the sandbox, from the carriers' usual quotes for the leg. Marked simulated; the
 *  screen only offers them where simulated data may be made (rule 6). */
export function sampleSpotBids(o: SpotOffer, quotes: Ranked[]): SpotBid[] {
  const out: SpotBid[] = [];
  for (const q of quotes) {
    if (!o.partyIds.includes(q.partyId)) continue;
    const r = rng(Number.parseInt(hash(`${o.id}:${q.partyId}`).slice(0, 8), 36) >>> 0);
    if (r() < 0.25 && out.length) continue; // some carriers do not bid
    const rate = Math.round(q.rate * (0.92 + r() * 0.16));
    if (!(rate > 0)) continue;
    out.push({ id: `sbid_${o.id}_${q.partyId}`, offerId: o.id, partyId: q.partyId, rate, ccy: q.ccy, rateInr: Math.round(toInr(rate, q.ccy)), via: 'sample' });
  }
  return out;
}
