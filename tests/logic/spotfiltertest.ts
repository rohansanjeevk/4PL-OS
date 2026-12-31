// Spot loads queue filter (#1844): same closing-with-no-bid meaning as the spot summary.
import { ok, done } from './_ok';
import { filterSpotOffers } from '../../src/kernel/spot';
import { spotPoolSummary } from '../../src/kernel/metrics';

const H = 3600_000, now = 100 * H;
const o = (id: string, status: 'open' | 'awarded' | 'cancelled', bids: number, closesAt = 102 * H) => ({ id, status, openedAt: 90 * H, closesAt, bids: Array.from({ length: bids }) });
const offers = [o('a', 'open', 0), o('b', 'open', 2), o('c', 'open', 0, 120 * H), o('d', 'open', 0, 99 * H), o('e', 'awarded', 3), o('f', 'cancelled', 0)];
const ids = (xs: { id: string }[]) => xs.map((x) => x.id).join(',');

ok('all keeps every offer in order', ids(filterSpotOffers(offers, 'all', now)) === 'a,b,c,d,e,f');
ok('open keeps only open offers', ids(filterSpotOffers(offers, 'open', now)) === 'a,b,c,d');
ok('finished keeps awarded and cancelled', ids(filterSpotOffers(offers, 'finished', now)) === 'e,f');
ok('closing with no bid: open, no bid, within 4 hours, not already closed', ids(filterSpotOffers(offers, 'closingNoBid', now)) === 'a');
ok('the queue count agrees with the summary count', filterSpotOffers(offers, 'closingNoBid', now).length === spotPoolSummary(offers, now).closingNoBid);
ok('an unknown clock shows none of that queue rather than guessing', filterSpotOffers(offers, 'closingNoBid', NaN).length === 0);
done();
