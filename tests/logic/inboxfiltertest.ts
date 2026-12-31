// The alerts inbox queue filter (#1948): unread/read partition the list by the same read set the
// header count uses, all keeps everything, and order is kept.
import { ok, done } from './_ok';
import { filterInbox, unreadCount, type InboxItem } from '../../src/kernel/inbox';

const item = (key: string, at: number): InboxItem => ({ key, kind: 'plan', subject: key, at, status: null, ref: key });
const items = [item('plan:c', 30), item('mention:n1', 20), item('plan:a', 10)];
const read = new Set(['plan:c', 'plan:gone']);

ok('unread keeps only items not in the read set', filterInbox(items, read, 'unread').map((x) => x.key).join(',') === 'mention:n1,plan:a');
ok('read keeps only listed items in the read set', filterInbox(items, read, 'read').map((x) => x.key).join(',') === 'plan:c');
ok('all keeps everything in order', filterInbox(items, read, 'all').map((x) => x.key).join(',') === 'plan:c,mention:n1,plan:a');
ok('unread and read partition the list', filterInbox(items, read, 'unread').length + filterInbox(items, read, 'read').length === items.length);
ok('the unread queue agrees with the header count', filterInbox(items, read, 'unread').length === unreadCount(items, read));
ok('nothing read leaves the read queue empty', filterInbox(items, new Set(), 'read').length === 0);
ok('everything read leaves the unread queue empty', filterInbox(items, new Set(items.map((x) => x.key)), 'unread').length === 0);
ok('an empty inbox stays empty in every queue', filterInbox([], read, 'unread').length === 0 && filterInbox([], read, 'all').length === 0);

done();
