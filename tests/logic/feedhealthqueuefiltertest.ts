// Feed health queue filter (#2106): queues mean the issue, aside and state each row already states.
import { ok, done } from './_ok';
import { feedsToCheck, filterFeedHealth, type FeedHealth, type FeedHealthQueue } from '../../src/kernel/feedhealth';

const issue = { key: 'k', state: 'quiet' as const, text: 't', todo: 'd', since: 0 };
const aside = { by: 'p', at: 0 };
const rows = [
  { state: 'quiet', issue },
  { state: 'failing', issue, aside },
  { state: 'fine' },
  { state: 'learning' },
  { state: 'unknown' },
  { state: 'paused' },
  { state: 'ended' },
  { state: 'waiting' },
] as unknown as FeedHealth[];
const idx = (q: FeedHealthQueue) => filterFeedHealth(rows, q).map((r) => rows.indexOf(r)).join(',');
ok('all keeps every feed in order', idx('all') === '0,1,2,3,4,5,6,7');
ok('needs attention is an issue not put to one side', idx('attention') === '0');
ok('needs attention agrees with feedsToCheck', filterFeedHealth(rows, 'attention').length === feedsToCheck(rows).length);
ok('put to one side', idx('aside') === '1');
ok('arriving as usual', idx('usual') === '2');
ok('other states', idx('other') === '3,4,5,6,7');
ok('the four queues partition the list', ['attention', 'aside', 'usual', 'other'].reduce((n, q) => n + filterFeedHealth(rows, q as FeedHealthQueue).length, 0) === rows.length);
ok('a feed with an issue is never usual or other', !filterFeedHealth(rows, 'usual').includes(rows[0]) && !filterFeedHealth(rows, 'other').includes(rows[1]));
ok('no feeds, no queue entries', filterFeedHealth([], 'attention').length === 0);
done();
