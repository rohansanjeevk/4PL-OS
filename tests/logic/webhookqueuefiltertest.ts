// The client webhook list queue filter (#1970): needs attention and working partition the list by the same
// hookState and failures each row states; a paused webhook is never in the failing or working queues.
import { ok, done } from './_ok';
import { filterWebhooks, type WebhookRow } from '../../src/kernel/webhooks';

const row = (id: string, over: Partial<WebhookRow>): WebhookRow => ({
  id,
  clientId: 'c1',
  url: 'https://erp.example.com/hooks/4pl',
  kinds: ['milestone'],
  createdAt: 0,
  failures: 0,
  ...over,
});
const clean = row('clean', {});
const failing = row('failing', { failures: 3 });
const paused = row('paused', { failures: 10, pausedAt: 1, pausedReason: 'kept failing' });
const rows = [clean, failing, paused];
const ids = (q: Parameters<typeof filterWebhooks>[1]) => filterWebhooks(rows, q).map((w) => w.id).join(',');

ok('all webhooks shows every row', ids('all') === 'clean,failing,paused');
ok('needs attention is paused or failing', ids('attention') === 'failing,paused');
ok('paused is only the paused webhook', ids('paused') === 'paused');
ok('failing is a working webhook with failures in a row', ids('failing') === 'failing');
ok('working is on with no failures in a row', ids('working') === 'clean');
ok(
  'needs attention and working partition the list',
  filterWebhooks(rows, 'attention').length + filterWebhooks(rows, 'working').length === rows.length,
);
ok('a paused webhook is never in the failing queue', !filterWebhooks(rows, 'failing').some((w) => w.id === 'paused'));
ok('a paused webhook is never in the working queue', !filterWebhooks(rows, 'working').some((w) => w.id === 'paused'));
ok('an empty list stays empty in every queue', (['attention', 'paused', 'failing', 'working', 'all'] as const).every((q) => filterWebhooks([], q).length === 0));
done();
