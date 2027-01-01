import { ok, done } from './_ok';
import { practiceFeedRows } from '../../src/kernel/practicefeedfilter';

const feeds = [{ source: { id: 'practice', simulated: true }, state: 'quiet' }, { source: { id: 'real', simulated: false }, state: 'failing' }, { source: { id: 'unknown' }, state: 'unknown' }];
ok('the default shows every source in its original order', practiceFeedRows(feeds, false, true).map((f) => f.source.id).join() === 'practice,real,unknown');
ok('the practice filter shows only explicitly simulated sources', practiceFeedRows(feeds, true, true).map((f) => f.source.id).join() === 'practice');
ok('the filter does not apply outside a workspace that can simulate', practiceFeedRows(feeds, true, false).length === 3);
ok('an empty practice result remains empty without inventing a source', practiceFeedRows(feeds.slice(1), true, true).length === 0);
ok('filtering does not mutate the original list or its health states', feeds.length === 3 && feeds[1].state === 'failing');
done();
