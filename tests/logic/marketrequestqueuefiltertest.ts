// Marketplace lane-request queue filter (#2056): needs attention is still open (not closed, not
// practice-awarded, as the card states) with no live quote yet; open and finished partition the requests,
// and a finished request with quotes is still in the with-live-quotes queue.
import { ok, done } from './_ok';
import { filterMarketRequests, type MarketRequestRow } from '../../src/kernel/marketplace';

const row = (id: string, closed: boolean, awarded: boolean, liveQuotes: number) => ({ id, closed, awarded, liveQuotes }) satisfies MarketRequestRow & { id: string };
const openNoQuote = row('a', false, false, 0);
const openQuoted = row('b', false, false, 2);
const closedQuoted = row('c', true, false, 1);
const awardedNoQuote = row('d', false, true, 0);
const closedNoQuote = row('e', true, false, 0);
const rows = [openNoQuote, openQuoted, closedQuoted, awardedNoQuote, closedNoQuote];
const ids = (q: Parameters<typeof filterMarketRequests>[1]) => filterMarketRequests(rows, q).map((r) => r.id).join(',');

ok('all requests is every request, in order', ids('all') === 'a,b,c,d,e');
ok('needs attention is open with no live quote yet', ids('attention') === 'a');
ok('open is neither closed nor awarded', ids('open') === 'a,b');
ok('finished is closed or awarded, and partitions with open', ids('finished') === 'c,d,e' && filterMarketRequests(rows, 'open').length + filterMarketRequests(rows, 'finished').length === rows.length);
ok('with live quotes follows the live-provider count, finished or not', ids('quoted') === 'b,c');
ok('an awarded request needs no attention even with no live quote', !filterMarketRequests(rows, 'attention').includes(awardedNoQuote));
ok('an empty list stays empty in every queue', (['attention', 'open', 'quoted', 'finished', 'all'] as const).every((q) => filterMarketRequests([], q).length === 0));

done();
