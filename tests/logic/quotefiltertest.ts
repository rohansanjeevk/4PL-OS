// Quote queue filter (#1862): the five statuses partition the quotes; all keeps their order, and
// the sent queue is the out-with-clients count the page head shows.
import { filterQuotes, type QuoteState } from '../../src/kernel/quote';
import { ok, done } from './_ok';

const quote = (id: string, status: QuoteState['status']) => ({ id, status });
const quotes = [quote('draft-1', 'draft'), quote('sent-1', 'sent'), quote('won-1', 'won'), quote('lost-1', 'lost'), quote('withdrawn-1', 'withdrawn'), quote('sent-2', 'sent')];
const ids = (q: Parameters<typeof filterQuotes>[1]) => filterQuotes(quotes, q).map((x) => x.id).join();

ok('all shows every quote in order', ids('all') === 'draft-1,sent-1,won-1,lost-1,withdrawn-1,sent-2');
ok('sent is the queue out with clients', ids('sent') === 'sent-1,sent-2');
ok('draft, won, lost and withdrawn are their own queues', ids('draft') === 'draft-1' && ids('won') === 'won-1' && ids('lost') === 'lost-1' && ids('withdrawn') === 'withdrawn-1');
ok(
  'the five queues partition the quotes',
  filterQuotes(quotes, 'draft').length + filterQuotes(quotes, 'sent').length + filterQuotes(quotes, 'won').length + filterQuotes(quotes, 'lost').length + filterQuotes(quotes, 'withdrawn').length === quotes.length,
);
ok('no quotes filters to nothing', filterQuotes([], 'sent').length === 0);
done();
