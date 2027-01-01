// No made-up price in Live (#1513). `quote()` in orders.ts is a practice formula, and a price that reaches a carrier becomes the
// load's agreed cost, what its invoice is checked against, and a figure in a letter. So in Live a price is one of three things:
//
//   card    a rate card in force, at that card's own price today (agreed.ts)
//   typed   a person entered it; the event says who and when
//   bid     a carrier's bid on a spot offer, that a person awarded
//
// `guardLivePrices` runs in the kernel's `put`, so nothing else can be written whatever a screen or an agent does. Tenders sent
// before it have no such mark: `projectOrders` calls them `formula`, and `legContract` does not take them for an agreement.
import { isDesk } from './agents/contract';
import { contractPrice, type AgreedCtx } from './agreed';
import { SAMPLE_CARD_SOURCE } from './audit';
import { toInr, type LoadState } from './orders';
import type { KernelEvent } from './types';

export interface LivePriceCtx extends AgreedCtx {
  workspace: 'live' | 'sandbox';
  loads: Map<string, LoadState>;
  events: readonly KernelEvent[];
  /** the signed-in person */
  me: string;
}
/** The signed-in person, as themselves: an agent, a desk, the simulator or a name nobody signed in with is not one (as in gate.ts). */
const isMe = (actor: unknown, me: string) => !!me && actor === me && me !== 'system' && me !== 'sim' && !isDesk(me);
export class LivePriceError extends Error {}
const no = (why: string): never => {
  throw new LivePriceError(why);
};

/** Refuses a write in Live that would put a made-up price in front of a carrier, or on record as agreed. */
export function guardLivePrices(written: readonly KernelEvent[], ctx: () => LivePriceCtx, workspace: 'live' | 'sandbox'): void {
  if (workspace !== 'live') return;
  for (const e of written) {
    if (!e) continue;
    if (e.type === 'TENDER_SENT') {
      const t = e.tender;
      const c = ctx();
      if (!(Number.isFinite(t.rate) && t.rate > 0) || Math.abs(toInr(t.rate, t.ccy) - t.rateInr) > Math.max(1, t.rateInr * 0.001)) no('The price is not a clear amount.');
      if (t.card) {
        const load = c.loads.get(t.loadId) ?? no('The load is not on record.');
        const p = contractPrice(load, t.legSeq, t.partyId, c);
        const card = c.rateCards.get(t.card.id);
        const made = card && (card.versions?.find((v) => v.version === t.card!.version) ?? card);
        if (!p?.card || !made || made.source === SAMPLE_CARD_SOURCE || made.publishedBy === 'system' || p.card.id !== t.card.id || p.card.version !== t.card.version || p.ccy !== t.ccy || Math.abs(p.rate - t.rate) > 1)
          no('This is not the agreed rate now in force. Look at the load again, or type the price the carrier gave you.');
      } else if (t.priced === 'typed') {
        if (!isMe(e.actor, c.me)) no('No carrier has an agreed rate for this leg. A person must type the price.');
      } else if (t.priced === 'bid') {
        const offer = c.events.find((x) => x.type === 'SPOT_OFFERED' && x.offer.loadId === t.loadId && x.offer.legSeq === t.legSeq && c.events.some((b) => b.type === 'SPOT_BID' && b.bid.offerId === x.offer.id && b.bid.partyId === t.partyId && b.bid.rate === t.rate && b.bid.ccy === t.ccy && b.bid.via === 'manual'));
        if (!isMe(e.actor, c.me) || !offer) no('No bid from this carrier at this price is on record.');
      } else no('This price is not from a rate card, a bid or a person. In Live a carrier is offered only a price somebody agreed or typed.');
    } else if (e.type === 'TENDER_PRICE_SET') {
      if (!isMe(e.actor, ctx().me) || !(Number.isFinite(e.rate) && e.rate > 0)) no('A person must type the price that was agreed.');
    } else if (e.type === 'LOAD_BOOKED') {
      const c = ctx();
      if (!isMe(e.actor, c.me) && c.loads.get(e.loadId)?.legs.some((l) => l.accepted?.formula)) no('A price on this load came from a formula, not an agreement. A person must confirm it before it is booked.');
    } else if (e.type === 'SPOT_BID') {
      if (e.bid.via !== 'manual' || !isMe(e.actor, ctx().me)) no('In Live a signed-in person must enter the carrier’s bid. Practice and link bids are for the sandbox.');
    } else if (e.type === 'SHARED_LOAD_OFFERED' || e.type === 'SHARED_LOAD_BOOKED') {
      no('A shared load is offered and booked in the sandbox only for now.');
    } else if (e.type === 'RATECARD_PUBLISHED') {
      if (e.card?.source === SAMPLE_CARD_SOURCE) no('Sample rate cards are made up, and are for the sandbox.');
    }
  }
}
