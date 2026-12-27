// Spot capacity pool (#189): an offer to a pool of carriers, bids ranked on cost, on-time record and
// carbon, blocked carriers kept out, and an award within the admin's limit or by a person.
import { ok, done } from './_ok';
import { projectSpot, offerErrors, bidErrors, spotAwardErrors, rankSpotBids, awardDecision, counterDraft, sampleSpotBids, withinLimit, spotCarrierLinkFor, spotCarrierLinkId, spotCarrierLinkUrl, carrierInvitation, linkBid, DEFAULT_SPOT_LIMITS, type SpotOffer } from '../../src/kernel/spot';
import type { LoadState, Ranked, Scorecard } from '../../src/kernel/orders';

let t = 1_000_000;
const E = (x: any, at?: number) => ({ id: 'e' + t, aggregateId: '_spot', shipmentId: '_spot', occurredAt: at ?? t, recordedAt: at ?? t++, source: 'manual', actor: 'u', ...x }) as any;
const H = 3600_000;
const offer: SpotOffer = { id: 'spot1', loadId: 'L1', legSeq: 1, partyIds: ['MAEU', 'HLCU', 'CMDU'], closesAt: 1_000_000 + 4 * H, ceilingInr: 120_000 };
const bid = (partyId: string, rateInr: number, id = `b_${partyId}`) => ({ id, offerId: 'spot1', partyId, rate: rateInr, ccy: 'INR' as const, rateInr, via: 'manual' as const });

const load = {
  id: 'L1', ref: 'LD-1', status: 'Planning', weightKg: 10_000, volumeCbm: 30, startAt: 1_000_000 + 24 * H, requiredAt: 1_000_000 + 72 * H,
  legs: [{ seq: 1, mode: 'ocean', from: 'INNSA', to: 'NLRTM', tenders: [] }],
} as unknown as LoadState;
const card = (partyId: string, onTimePct: number, legs: number): Scorecard => ({ partyId, legs, onTime: Math.round(onTimePct * legs), onTimePct, avgDelayH: 0, tenders: 0, accepted: 0, acceptPct: 0.8 });
const cards = new Map([['MAEU', card('MAEU', 0.95, 40)], ['HLCU', card('HLCU', 0.5, 40)], ['CMDU', card('CMDU', 0.9, 2)]]);
const nobody = { has: () => false };

// projection: offer, bids, a revision, and the guards
let st = projectSpot([E({ type: 'SPOT_OFFERED', offer }), E({ type: 'SPOT_BID', bid: bid('MAEU', 100_000) }), E({ type: 'SPOT_BID', bid: bid('HLCU', 90_000) })]);
let o = st.offers.get('spot1')!;
ok('an offer and its bids are projected', o.status === 'open' && o.bids.length === 2 && o.openedBy === 'u');
ok('the award limit starts at zero', st.limits.maxAwardInr === 0 && !withinLimit(o, 1, st.limits));
st = projectSpot([E({ type: 'SPOT_OFFERED', offer }), E({ type: 'SPOT_BID', bid: bid('MAEU', 100_000) }), E({ type: 'SPOT_BID', bid: bid('MAEU', 98_000, 'b_MAEU2') })]);
o = st.offers.get('spot1')!;
ok('a revised bid replaces the earlier one', o.bids.length === 1 && o.bids[0].rateInr === 98_000 && o.bids[0].revisions === 1);
st = projectSpot([
  E({ type: 'SPOT_OFFERED', offer }),
  E({ type: 'SPOT_BID', bid: bid('ONEY', 1) }), // not in the pool
  E({ type: 'SPOT_BID', bid: bid('MAEU', 0) }), // no price
  E({ type: 'SPOT_BID', bid: bid('HLCU', 90_000) }, offer.closesAt + 1), // after the close
]);
ok('bids from outside the pool, without a price, or after the close are ignored', st.offers.get('spot1')!.bids.length === 0);
st = projectSpot([E({ type: 'SPOT_OFFERED', offer: { ...offer, partyIds: ['MAEU'] } })]);
ok('an offer to one carrier is not a pool and is ignored', st.offers.size === 0);

// ranking: HLCU is cheapest but late half the time, so MAEU leads on cost, on-time and carbon together
st = projectSpot([E({ type: 'SPOT_OFFERED', offer }), E({ type: 'SPOT_BID', bid: bid('MAEU', 100_000) }), E({ type: 'SPOT_BID', bid: bid('HLCU', 90_000) }), E({ type: 'SPOT_BID', bid: bid('CMDU', 130_000) })]);
o = st.offers.get('spot1')!;
const ranked = rankSpotBids(o, load, cards);
ok('the cheapest bid does not win when it is often late', ranked[0].bid.partyId === 'MAEU', ranked.map((r) => `${r.bid.partyId}:${r.score.toFixed(3)}`).join(' '));
ok('each ranked bid carries its on-time record, legs behind it and estimated carbon', ranked.every((r) => r.legsSeen > 0 && r.co2Kg > 0 && r.onTimePct > 0));
ok('ranks are 1..n in score order', ranked.map((r) => r.rank).join() === '1,2,3' && ranked[0].score >= ranked[1].score && ranked[1].score >= ranked[2].score);

// the award decision: wait, person, or within limits
ok('while bidding is open the decision is to wait', awardDecision(o, ranked, { maxAwardInr: 200_000, counter: DEFAULT_SPOT_LIMITS.counter }, nobody, offer.closesAt - 1).kind === 'wait');
ok('after the close with no limit set, a person awards', awardDecision(o, ranked, DEFAULT_SPOT_LIMITS, nobody, offer.closesAt + 1).kind === 'person');
ok('after the close, a leading bid under the limit and ceiling is within limits', awardDecision(o, ranked, { maxAwardInr: 110_000, counter: DEFAULT_SPOT_LIMITS.counter }, nobody, offer.closesAt + 1).kind === 'within-limit');
ok('a leading bid above the limit goes to a person', awardDecision(o, ranked, { maxAwardInr: 95_000, counter: DEFAULT_SPOT_LIMITS.counter }, nobody, offer.closesAt + 1).kind === 'person');
const dear = { ...o, ceilingInr: 95_000 };
ok('a leading bid above the offer ceiling goes to a person', awardDecision(dear, ranked, { maxAwardInr: 200_000, counter: DEFAULT_SPOT_LIMITS.counter }, nobody, offer.closesAt + 1).kind === 'person');
ok('a blocked leading carrier goes to a person', awardDecision(o, ranked, { maxAwardInr: 200_000, counter: DEFAULT_SPOT_LIMITS.counter }, { has: (p: string) => p === 'MAEU' }, offer.closesAt + 1).kind === 'person');

// limits are events, and the award records whether it was within them
const limitsEv = E({ type: 'SPOT_LIMITS_SET', limits: { maxAwardInr: 110_000, counter: { stepPct: 2, maxPct: 5 } } });
st = projectSpot([limitsEv, E({ type: 'SPOT_OFFERED', offer }), E({ type: 'SPOT_BID', bid: bid('MAEU', 100_000) }), E({ type: 'SPOT_AWARDED', offerId: 'spot1', bidId: 'b_MAEU', partyId: 'MAEU', rateInr: 100_000 })]);
o = st.offers.get('spot1')!;
ok('an award within the limit in force says so', o.status === 'awarded' && o.award?.withinLimit === true && o.award?.partyId === 'MAEU');
st = projectSpot([E({ type: 'SPOT_OFFERED', offer }), E({ type: 'SPOT_BID', bid: bid('MAEU', 100_000) }), E({ type: 'SPOT_AWARDED', offerId: 'spot1', bidId: 'b_MAEU', partyId: 'MAEU', rateInr: 100_000 })]);
ok('with no limit set, an award is a person’s and says so', st.offers.get('spot1')!.award?.withinLimit === false);
st = projectSpot([E({ type: 'SPOT_OFFERED', offer }), E({ type: 'SPOT_BID', bid: bid('MAEU', 100_000) }), E({ type: 'SPOT_AWARDED', offerId: 'spot1', bidId: 'b_HLCU', partyId: 'HLCU', rateInr: 1 })]);
ok('an award that matches no bid is ignored', st.offers.get('spot1')!.status === 'open');
st = projectSpot([E({ type: 'SPOT_LIMITS_SET', limits: { maxAwardInr: -5, counter: { stepPct: 9, maxPct: 1 } } })]);
ok('invalid limits are ignored and the limit stays at zero', st.limits.maxAwardInr === 0);

// checks before writing: blocked carriers, a covered or tendered leg, a second open offer
const blockedHlcu = { has: (p: string) => p === 'HLCU' };
ok('a blocked carrier cannot be asked', offerErrors(offer, load, [], blockedHlcu, 1_000_000).some((e) => /blocked/.test(e)));
ok('a clean offer passes', offerErrors(offer, load, [], nobody, 1_000_000).length === 0);
const covered = { ...load, legs: [{ seq: 1, mode: 'ocean', from: 'INNSA', to: 'NLRTM', tenders: [], accepted: { partyId: 'MAEU' } }] } as unknown as LoadState;
ok('a covered leg cannot be offered', offerErrors(offer, covered, [], nobody, 1_000_000).some((e) => /already covered/.test(e)));
const tendered = { ...load, legs: [{ seq: 1, mode: 'ocean', from: 'INNSA', to: 'NLRTM', tenders: [], live: { partyId: 'MAEU' } }] } as unknown as LoadState;
ok('a leg with a tender out cannot be offered to a pool at the same time', offerErrors(offer, tendered, [], nobody, 1_000_000).some((e) => /already has a tender out/.test(e)));
st = projectSpot([E({ type: 'SPOT_OFFERED', offer })]);
ok('a second open offer on the same leg is refused', offerErrors({ ...offer, id: 'spot2' }, load, st.offers.values(), nobody, 1_000_000).some((e) => /already has a spot offer open/.test(e)));
o = st.offers.get('spot1')!;
ok('a blocked carrier cannot bid', bidErrors(o, bid('HLCU', 90_000), blockedHlcu, 1_000_000).some((e) => /blocked/.test(e)));
ok('a late bid is refused with the reason', bidErrors(o, bid('MAEU', 90_000), nobody, offer.closesAt + 1).some((e) => /closed/.test(e)));
st = projectSpot([E({ type: 'SPOT_OFFERED', offer }), E({ type: 'SPOT_BID', bid: bid('HLCU', 90_000) })]);
ok('a blocked carrier cannot be awarded', spotAwardErrors(st.offers.get('spot1')!, 'b_HLCU', blockedHlcu).some((e) => /blocked/.test(e)));

// counter-offer draft within limits, and practice bids
st = projectSpot([E({ type: 'SPOT_OFFERED', offer }), E({ type: 'SPOT_BID', bid: bid('CMDU', 130_000) })]);
o = st.offers.get('spot1')!;
const draft = counterDraft(o, o.bids[0], DEFAULT_SPOT_LIMITS, { loadRef: 'LD-1', from: 'INNSA', to: 'NLRTM' });
ok('a counter draft asks for the step within the limits and names the load and close', !!draft && /1,27,400/.test(draft) && /LD-1/.test(draft), draft ?? 'no draft');
ok('no counter draft when the limits allow none', counterDraft(o, o.bids[0], { maxAwardInr: 0, counter: { stepPct: 0, maxPct: 0 } }, { loadRef: 'LD-1', from: 'INNSA', to: 'NLRTM' }) === null);
const quotes = ['MAEU', 'HLCU', 'CMDU', 'ONEY'].map((partyId) => ({ partyId, rate: 100_000, ccy: 'INR', rateInr: 100_000 })) as unknown as Ranked[];
const samples = sampleSpotBids(offer, quotes);
ok('practice bids come only from the pool and say they are simulated', samples.length > 0 && samples.every((b) => offer.partyIds.includes(b.partyId) && b.via === 'sample' && b.rateInr > 0));
ok('practice bids are deterministic for an offer', JSON.stringify(sampleSpotBids(offer, quotes)) === JSON.stringify(samples));

// cancelling and withdrawing
st = projectSpot([E({ type: 'SPOT_OFFERED', offer }), E({ type: 'SPOT_BID', bid: bid('MAEU', 100_000) }), E({ type: 'SPOT_BID_WITHDRAWN', offerId: 'spot1', bidId: 'b_MAEU' }), E({ type: 'SPOT_CANCELLED', offerId: 'spot1', reason: 'Load postponed' })]);
o = st.offers.get('spot1')!;
ok('a withdrawn bid goes and a cancelled offer stays cancelled', o.bids.length === 0 && o.status === 'cancelled' && o.cancelled?.reason === 'Load postponed');

// carrier practice link: own invitation only, bid joins the ranking, late/blocked refused
st = projectSpot([E({ type: 'SPOT_OFFERED', offer })]);
o = st.offers.get('spot1')!;
const linkEv = spotCarrierLinkFor(o, 'MAEU', true);
ok('a practice link is deterministic and expires at the close', linkEv.type === 'SPOT_CARRIER_LINK_SET' && linkEv.linkId === spotCarrierLinkId('spot1', 'MAEU') && linkEv.expiresAt === offer.closesAt && spotCarrierLinkUrl('https://x.test/', linkEv.linkId) === `https://x.test/spot.html#t=${linkEv.linkId}`);
let threw = '';
try { spotCarrierLinkFor(o, 'MAEU'); } catch (e) { threw = (e as Error).message; }
ok('a non-simulated link is refused; the real route stays with #12', /practice only/.test(threw));
st = projectSpot([E({ type: 'SPOT_OFFERED', offer }), E(linkEv), E({ type: 'SPOT_BID', bid: bid('HLCU', 90_000) })]);
const invite = carrierInvitation(st, spotCarrierLinkId('spot1', 'MAEU'), load)!;
ok('the invitation shows the lane, dates and closing time', !!invite && invite.from.length > 0 && invite.to.length > 0 && invite.closesAt === offer.closesAt && invite.startAt === load.startAt);
ok('the invitation never carries the ceiling, other bids, revenue or margin', !/ceiling|revenue|margin|90000|90,000|HLCU/i.test(JSON.stringify(invite)), JSON.stringify(invite));
ok('an unknown link shows nothing', carrierInvitation(st, 'spotlink-nope', load) === null);
const lb = linkBid(st, spotCarrierLinkId('spot1', 'MAEU'), 95_000, 'INR', nobody, 1_000_000);
ok('a link bid is a deterministic event marked via link', lb.type === 'SPOT_BID' && lb.bid.id === 'sbid_spot1_MAEU_link' && lb.bid.via === 'link');
st = projectSpot([E({ type: 'SPOT_OFFERED', offer }), E(linkEv), E({ type: 'SPOT_BID', bid: bid('HLCU', 90_000) }), E(lb)]);
ok('a link bid joins the existing ranking', rankSpotBids(st.offers.get('spot1')!, load, cards).some((r) => r.bid.via === 'link' && r.bid.partyId === 'MAEU'));
st = projectSpot([E({ type: 'SPOT_OFFERED', offer }), E(lb)]); // no link event first
ok('a link bid without its link event is ignored', st.offers.get('spot1')!.bids.length === 0);
for (const [label, fn, re] of [
  ['late', () => linkBid(projectSpot([E({ type: 'SPOT_OFFERED', offer }), E(linkEv)]), spotCarrierLinkId('spot1', 'MAEU'), 1, 'INR', nobody, offer.closesAt + 1), /expired|closed/],
  ['blocked', () => linkBid(projectSpot([E({ type: 'SPOT_OFFERED', offer }), E(linkEv)]), spotCarrierLinkId('spot1', 'MAEU'), 1, 'INR', { has: (p: string) => p === 'MAEU' }, 1_000_000), /blocked/],
] as const) {
  let msg = '';
  try { fn(); } catch (e) { msg = (e as Error).message; }
  ok(`a ${label} link bid is refused with the reason`, re.test(msg), msg);
}

done();
