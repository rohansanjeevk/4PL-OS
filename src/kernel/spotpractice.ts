// Read-only practice spot-pool follow-up: no current bid does not imply no reply.
import type { SpotOfferState } from './spot';
import type { LoadState } from './orders';
import type { TeamKind } from './teamkind';

export function practiceCarriersWithoutBid(offer: SpotOfferState, load: Pick<LoadState, 'id' | 'simulated'>, now: number, canSimulate: boolean): string[] | null {
  if (!canSimulate || !load.simulated || load.id !== offer.loadId || offer.status !== 'open' || !Number.isFinite(now) || !Number.isFinite(offer.closesAt)) return null;
  const withBid = new Set(offer.bids.map((bid) => bid.partyId));
  return offer.partyIds.filter((id) => !withBid.has(id));
}

/** Current projected sample bid amounts, not a reconstruction of earlier bids. Internal team use only. */
export function practiceSpotSampleRates(offer: SpotOfferState, load: Pick<LoadState, 'id' | 'simulated'>, now: number, canSimulate: boolean, teamKind: TeamKind, canViewCosts: boolean): number[] | null {
  if (!canSimulate || teamKind !== '4pl' || !canViewCosts || !load.simulated || load.id !== offer.loadId || offer.status !== 'open' || !Number.isFinite(now) || !Number.isFinite(offer.openedAt) || !Number.isFinite(offer.closesAt) || offer.openedAt > now) return null;
  const seen = new Set<string>();
  const rates: number[] = [];
  for (const b of offer.bids) {
    if (b.via !== 'sample' || b.offerId !== offer.id || !offer.partyIds.includes(b.partyId) || !Number.isFinite(b.at) || b.at < offer.openedAt || b.at > offer.closesAt || b.at > now || !Number.isFinite(b.rateInr) || b.rateInr <= 0) continue;
    if (seen.has(b.partyId)) return null; // the projection normally keeps one current bid per carrier
    seen.add(b.partyId);
    rates.push(b.rateInr);
  }
  return rates;
}
