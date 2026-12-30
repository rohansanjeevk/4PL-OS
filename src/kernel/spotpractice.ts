// Read-only practice spot-pool follow-up: no current bid does not imply no reply.
import { isClosed, type SpotOfferState } from './spot';
import type { LoadState } from './orders';

export function practiceCarriersWithoutBid(offer: SpotOfferState, load: Pick<LoadState, 'id' | 'simulated'>, now: number, canSimulate: boolean): string[] | null {
  if (!canSimulate || !load.simulated || load.id !== offer.loadId || offer.status !== 'open' || !Number.isFinite(now) || !Number.isFinite(offer.closesAt) || isClosed(offer, now)) return null;
  const withBid = new Set(offer.bids.map((bid) => bid.partyId));
  return offer.partyIds.filter((id) => !withBid.has(id));
}
