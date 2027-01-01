// The playbook drafts waiting-list queue filter (#1990): new kinds and changed since published partition the
// waiting list by the same published-topic meaning each draft card states.
import { ok, done } from './_ok';
import { filterWaitingDrafts } from '../../src/kernel/knowhow';

const waiting = [{ topic: 'late' }, { topic: 'damage' }, { topic: 'customs' }];
const published = new Set(['damage']);
const topics = (q: Parameters<typeof filterWaitingDrafts>[1]) => filterWaitingDrafts(waiting, q, published).map((t) => t.topic).join(',');

ok('all waiting shows every draft', topics('all') === 'late,damage,customs');
ok('new kinds have nothing published yet', topics('new') === 'late,customs');
ok('changed drafts would replace a published version', topics('changed') === 'damage');
ok(
  'new and changed partition the waiting list',
  filterWaitingDrafts(waiting, 'new', published).length + filterWaitingDrafts(waiting, 'changed', published).length === waiting.length,
);
ok('a changed draft is never in the new queue', !filterWaitingDrafts(waiting, 'new', published).some((t) => t.topic === 'damage'));
ok('with nothing published, every waiting draft is new', filterWaitingDrafts(waiting, 'new', new Set()).length === waiting.length);
ok('with nothing published, the changed queue is empty', filterWaitingDrafts(waiting, 'changed', new Set()).length === 0);
ok('an empty list stays empty in every queue', (['new', 'changed', 'all'] as const).every((q) => filterWaitingDrafts([], q, published).length === 0));
done();
