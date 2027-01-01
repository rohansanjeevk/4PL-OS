// Who a load is offered to, and at what price (#1499).
//
//   agreed     a carrier with a rate card in force on the leg that day, for that size: somebody on the team published it or
//              approved it in Client setup. The price is worked out by the freight audit's own rule (`legContract`), and
//              the tender names the card, so the invoice is checked against that card. A card agreed for one client is
//              used for that client only
//   practice   a sample client's load on a leg where nobody has an agreed rate: the practice catalogue's made-up prices,
//              as before, and marked as made up
//   none       a load of a client the team added, on a leg where nobody has an agreed rate: no price is filled in. The
//              carriers on record are listed with the reason, and a person types the rate or asks for bids
//
// Sample cards (samplecards.ts) are made up, so they never count as agreed. Live prices this way too (#1513), with no practice
// price for anybody (`ctx.live`) and the carriers this app lists by itself kept apart from those the team added. With no
// context (`ctx` null, callers that have no rate cards to pass) a load is ranked as it always was, except a live one, which has
// no price then.
import { cardAt, cardForClient, conv, legContract, money, noSizeText, SAMPLE_CARD_SOURCE, type CardState, type ChargeEvidence } from './audit';
import { dateFormat } from './intl';
import type { BookingPrice } from './bookingagent';
import { sizeOnCard } from './cardsize';
import { H } from './ids';
import { laneLegTemplates } from './lanes';
import { rankLeg, toInr, type Ccy, type LoadState, type Quote, type Ranked, type Scorecard, type Weights } from './orders';
import { project } from './projector';
import { CLIENT, LOC, PARTIES, isBuiltin } from './ref';
import { bookLegs, eligibleParties } from './sim';
import type { KernelEvent, ShipmentState } from './types';

export interface AgreedCtx {
  rateCards: Map<string, CardState>;
  evidence: ChargeEvidence;
  now: number;
  /** the live workspace: agreed or typed prices only (#1513) */
  live?: boolean;
  /** Carriers on booked loads in this workspace, regardless of lane. */
  bookedCarriers?: ReadonlySet<string>;
}
export interface NoRate {
  partyId: string;
  /** why it has no agreed rate for this leg, in words */
  why: string;
  /** Live: it comes with the app and nobody on the team added it or has a rate with it */
  listed?: true;
}
export interface LegOffers {
  /** `catalogue`: ranked as before, with no look at the rate cards (no context passed) */
  basis: 'agreed' | 'practice' | 'none' | 'catalogue';
  /** the carriers that can be offered the leg at a price, best first */
  ranked: Ranked[];
  /** the other carriers on record that run the mode there: asked only at a price somebody types, or by a bid */
  noRate: NoRate[];
}

const severalStops = (l: Pick<LoadState, 'trip'>) => (l.trip?.stops.length ?? 0) > 1;
export const startOf = (l: Pick<LoadState, 'startAt'>, now: number) => Math.max(l.startAt, now + 2 * H);
/** The load as the shipment it would become with these carriers, for pricing and the twin only; it is never written. */
export function trialShipment(load: LoadState, parties: Record<number, string>, now: number): ShipmentState | null {
  const { legs } = bookLegs(load.laneId, startOf(load, now), load.legs.map((l) => parties[l.seq] ?? l.accepted?.partyId ?? ''), 1, load.equipment.type);
  const id = `trial:${load.id}`;
  const plan = { ref: load.ref, clientId: load.clientId, origin: legs[0].from, destination: legs[legs.length - 1].to, incoterm: 'DAP', refs: {}, legs, weightKg: Math.round(load.weightKg), pieces: 0 };
  const e = { id: `trial:${load.id}`, aggregateId: id, shipmentId: id, type: 'SHIPMENT_CREATED', plan, occurredAt: now, recordedAt: now, source: 'system', actor: 'system' } as unknown as KernelEvent;
  return project([e], now).get(id) ?? null;
}
/** The contract's price for a carrier on a leg, worked out by the freight audit's own rule (`legContract`). */
export function contractPrice(load: LoadState, legSeq: number, partyId: string, ctx: AgreedCtx): BookingPrice | null {
  if (severalStops(load)) return null; // a rate for the direct road says nothing of a trip with several stops (#1514)
  const s = trialShipment(load, { [legSeq]: partyId }, ctx.now);
  const leg = s?.legs.find((l) => l.seq === legSeq);
  if (!s || !leg || leg.partyId !== partyId) return null;
  const latest = cardForClient(ctx.rateCards.get(`rc:${partyId}:${leg.from}:${leg.to}`), load.clientId);
  if (!latest) return null;
  const start = leg.milestones[0]?.plannedAt ?? ctx.now;
  const card = cardAt(latest, start);
  if (!(card.validFrom <= start && start <= card.validTo)) return null; // an expired card is not an agreed price
  const open = { ...load, legs: load.legs.map((l) => ({ ...l, accepted: undefined })) };
  const c = legContract(s, legSeq, ctx.rateCards, new Map([[s.id, open]]), { ...ctx.evidence, dieselAheadFrom: ctx.now });
  if (c.source !== 'ratecard' || !c.expected.length) return null;
  const rate = Math.round(c.expected.reduce((a, x) => a + conv(x.amount, x.ccy, card.ccy), 0));
  if (!(rate > 0)) return null;
  // a missing diesel price leaves fuel out; a truck or box size the card does not name has no price at all (#1499)
  const fuel = !c.evidenceMissing.includes('FUEL');
  const estimate = c.expected.find((x) => x.estimate)?.estimate;
  const note = !fuel ? ' Fuel is not counted: no diesel price is on record.' : estimate ? ` ${estimate}` : '';
  return { kind: 'contract', rate, ccy: card.ccy, rateInr: Math.round(toInr(rate, card.ccy)), why: `Rate card v${card.version}: ${c.expected.map((x) => `${x.code === 'BASE' ? 'freight' : x.code.toLowerCase()} ${money(x.amount, x.ccy)}`).join(', ')}.${note}`, complete: fuel, card: { id: card.id, version: card.version }, ...(estimate ? { estimate } : {}) };
}

const isSample = (c: { publishedBy: string; source?: string }) => c.publishedBy === 'system' || c.source === SAMPLE_CARD_SOURCE;
/** A sample client, or a plant of the practice shipper: its loads are practice from end to end. */
export const isPracticeClient = (id: string) => isBuiltin.client(id);
const day = (t: number) => dateFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(t);

/** A carrier as the app ships it. One the team has edited is the team's own. */
const isListed = (p: (typeof PARTIES)[number]) => isBuiltin.party(p.id) && !isBuiltin.edited(p);

/** Bookings identify a working relationship, but do not supply a price for another leg. */
export function bookedCarriers(loads: Iterable<LoadState>, live: boolean): Set<string> {
  const ids = new Set<string>();
  for (const load of loads) {
    if (load.status !== 'Booked' || (live && !load.live)) continue;
    for (const leg of load.legs) if (leg.accepted?.partyId) ids.add(leg.accepted.partyId);
  }
  return ids;
}

/** The carriers on record that can run a leg: the practice catalogue's own, and those the team added. */
export function carriersOn(leg: { mode: LoadState['legs'][number]['mode']; from: string; to: string }, rateCards?: Map<string, CardState>) {
  const usual = new Set(eligibleParties(leg.mode, leg.from).map((p) => p.id));
  const here = (p: (typeof PARTIES)[number]) => leg.mode !== 'road' || (p.country ?? 'IN') === LOC[leg.from]?.country;
  return PARTIES.filter((p) => p.kind === leg.mode && (usual.has(p.id) || (!isBuiltin.party(p.id) && here(p)) || !!rateCards?.has(`rc:${p.id}:${leg.from}:${leg.to}`)));
}

/** Whether anybody has published a rate for a leg that this client may use, in force that day or not. Sample cards are not counted. */
export function hasAgreedCard(leg: { mode: LoadState['legs'][number]['mode']; from: string; to: string }, clientId: string, ctx: AgreedCtx): boolean {
  return PARTIES.some((p) => {
    const card = cardForClient(ctx.rateCards.get(`rc:${p.id}:${leg.from}:${leg.to}`), clientId);
    return p.kind === leg.mode && !!card && (card.versions?.length ? card.versions : [card]).some((v) => !isSample(v));
  });
}

/** The rates the team has agreed, as one word that changes when one is added, changed or withdrawn. */
export const agreedKey = (ctx: AgreedCtx | null | undefined) => [...(ctx?.rateCards.values() ?? [])].filter((c) => !isSample(c)).map((c) => `${c.id}v${c.version}@${c.publishedAt}`).sort().join();

function whyNoRate(load: LoadState, leg: { from: string; to: string }, partyId: string, ctx: AgreedCtx): string {
  const any = ctx.rateCards.get(`rc:${partyId}:${leg.from}:${leg.to}`);
  const card = cardForClient(any, load.clientId);
  if (any && !card) return `Its rate on this lane was agreed for ${CLIENT[any.clientId ?? '']?.name ?? 'another client'}.`;
  if (!card) return 'No agreed rate on this lane.';
  const t = startOf(load, ctx.now);
  const c = cardAt(card, t);
  if (isSample(c)) return 'Only a sample rate on this lane, made up for practice.';
  if (severalStops(load)) return 'Its agreed rate is for the direct road, not for a trip with several stops.';
  if (!(c.validFrom <= t && t <= c.validTo)) return `Its agreed rate holds from ${day(c.validFrom)} to ${day(c.validTo)}, not on ${day(t)}.`;
  if (sizeOnCard(c.base, load.equipment.type) == null) return noSizeText(c, load.equipment.type);
  return 'Its rate card gives no price for this load.';
}

/** Who a leg of a load can be offered to, and at what price. `score` holds the carriers' scorecards. */
export function legOffers(load: LoadState, legSeq: number, score: Map<string, Scorecard>, ctx: AgreedCtx | null, w?: Weights, carbonPriceInr = 0): LegOffers {
  const rank = (price?: (q: Quote) => Quote, parties?: { id: string }[]) => rankLeg(load, legSeq, load.weightKg, load.volumeCbm, score, w, carbonPriceInr, price, parties);
  if (!ctx) return load.live ? { basis: 'none', ranked: [], noRate: [] } : { basis: 'catalogue', ranked: rank(), noRate: [] };
  const leg = laneLegTemplates(load.laneId).find((l) => l.seq === legSeq)!;
  const all = carriersOn(leg, ctx.rateCards);
  const known = new Set(ctx.bookedCarriers ?? []);
  for (const card of ctx.rateCards.values()) {
    if ((card.versions?.length ? card.versions : [card]).some((v) => !isSample(v))) known.add(card.partyId);
  }
  const t = startOf(load, ctx.now);
  const agreed = new Map<string, BookingPrice>();
  for (const p of all) {
    const card = cardForClient(ctx.rateCards.get(`rc:${p.id}:${leg.from}:${leg.to}`), load.clientId);
    if (!card || isSample(cardAt(card, t))) continue;
    const price = contractPrice(load, legSeq, p.id, ctx);
    if (price) agreed.set(p.id, price);
  }
  const rest = (skip: (id: string) => boolean) => all.filter((p) => !skip(p.id)).map((p): NoRate => ({ partyId: p.id, why: whyNoRate(load, leg, p.id, ctx), ...(ctx.live && isListed(p) && !known.has(p.id) ? { listed: true as const } : {}) })).sort((a, b) => Number(!!a.listed) - Number(!!b.listed));
  if (agreed.size) {
    const price = (q: Quote): Quote => {
      const a = agreed.get(q.partyId)!;
      return { ...q, rate: a.rate, ccy: a.ccy, rateInr: a.rateInr, basis: a.why, transitH: leg.transitH, card: a.card };
    };
    return { basis: 'agreed', ranked: rank(price, all.filter((p) => agreed.has(p.id))), noRate: rest((id) => agreed.has(id)) };
  }
  if (isPracticeClient(load.clientId) && !ctx.live) {
    const ranked = rank();
    return { basis: 'practice', ranked, noRate: rest((id) => ranked.some((r) => r.partyId === id)) };
  }
  return { basis: 'none', ranked: [], noRate: rest(() => false) };
}

/** An offer at a rate a person typed, for this load alone: what the carrier said on the phone, say. */
export function typedOffer(load: LoadState, legSeq: number, partyId: string, rate: number, ccy: Ccy, score: Map<string, Scorecard>): Ranked {
  if (!(Number.isFinite(rate) && rate > 0)) throw new Error('A rate is an amount above zero.');
  const leg = laneLegTemplates(load.laneId).find((l) => l.seq === legSeq)!;
  return rankLeg(load, legSeq, load.weightKg, load.volumeCbm, score, undefined, 0, (q) => ({ ...q, rate, ccy, rateInr: Math.round(toInr(rate, ccy)), basis: 'Rate typed in for this load', priced: 'typed' as const, transitH: leg.transitH }), [{ id: partyId }])[0];
}

/** What a load costs: accepted rates, and the best offer for each other leg. `open` names the legs nobody has a price for,
 *  which are left out of the sum and never counted as nothing. */
export function loadPrice(load: LoadState, score: Map<string, Scorecard>, ctx: AgreedCtx | null): { inr: number; open: number[]; practice: boolean; formula: number[] } {
  const out = { inr: 0, open: [] as number[], practice: false, formula: [] as number[] };
  for (const g of load.legs) {
    // Live, before #1513: accepted at a price nobody agreed. It is named, and left out of the sum
    if (g.accepted?.formula) {
      out.formula.push(g.seq);
      continue;
    }
    if (g.accepted) {
      out.inr += g.accepted.rateInr;
      continue;
    }
    const o = legOffers(load, g.seq, score, ctx);
    if (!o.ranked.length) out.open.push(g.seq);
    else out.inr += o.ranked[0].rateInr;
    if (o.basis === 'practice') out.practice = true;
  }
  return out;
}
