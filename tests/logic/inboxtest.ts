// The alerts inbox (#378): a person's own notifications as inbox items, newest first; the unread count; read state
// kept per person in the browser and trimmed to the items still listed; and a plan asked for by the inbox reaching
// the ops room once, whether or not it is already open.
import { ok, done } from './_ok';
import { bellText, fromAlerts, loadRead, markRead, newestFirst, onPlanRequest, readKey, requestPlan, saveRead, unreadCount, type InboxItem } from '../../src/kernel/inbox';
import type { MyAlert } from '../../src/kernel/alertsettings';

const t0 = Date.UTC(2026, 11, 19, 6);
const alert = (id: string, mins: number, extra: Partial<MyAlert> = {}): MyAlert => ({
  id,
  kind: 'plan',
  ref: `plan-${id}`,
  subject: `Ops plan waiting: ${id}`,
  status: 'held',
  createdAt: t0 + mins * 60_000,
  sendAfter: t0 + mins * 60_000,
  detail: null,
  ...extra,
});

const rows = [alert('a', 0), alert('c', 20, { status: 'sent' }), alert('b', 10), alert('x', 30, { kind: 'digest' }), alert('d', 5, { ref: '' })];
const items = fromAlerts(rows);
ok('only plan alerts with a plan id become items', items.length === 3, items.map((x) => x.key).join(','));
ok('newest first', items.map((x) => x.key).join(',') === 'plan:c,plan:b,plan:a');
ok('an item opens its plan', items[0].ref === 'plan-c' && items[0].kind === 'plan');
ok('the status is said in words', items[0].status === 'Sent' && /not sent/i.test(items[1].status ?? ''));
const radar = fromAlerts([alert('r', 50, { kind: 'radar', ref: 'radar:exc:s1', subject: 'Radar warnings: 2 shipments heading late', status: 'sent', detail: 'Simulated sender: recorded, not emailed.' })]);
ok('a radar digest is an inbox item, and a simulated send is not called sent', radar.length === 1 && radar[0].kind === 'radar' && radar[0].key === 'radar:r' && /simulated/.test(radar[0].status ?? ''));

// the unread count
ok('with nothing read, every item is unread', unreadCount(items, new Set()) === 3);
ok('a read item is not counted', unreadCount(items, new Set(['plan:b'])) === 2);
ok('a key for an item no longer listed is not counted', unreadCount(items, new Set(['plan:zz'])) === 3);
ok('an empty inbox has nothing unread', unreadCount([], new Set(['plan:a'])) === 0);
const all = markRead(new Set(), items.map((x) => x.key), items);
ok('mark all read leaves nothing unread', unreadCount(items, all) === 0);
const later = fromAlerts([...rows, alert('e', 40)]);
ok('a new alert after marking all read counts one', unreadCount(later, all) === 1);

// marking read trims keys of items gone from the list
const trimmed = markRead(new Set(['plan:gone', 'plan:a']), ['plan:b'], items);
ok('marking read keeps listed keys and drops the rest', [...trimmed].sort().join(',') === 'plan:a,plan:b');

// a second kind joins the same list (#379 will add mentions)
const mention: InboxItem = { key: 'mention:n1', kind: 'mention', subject: 'Asha mentioned you', at: t0 + 15 * 60_000, status: null, ref: 'note-1' };
const mixed = newestFirst([...items, mention, mention]);
ok('items of two kinds sort together, a repeat kept once', mixed.map((x) => x.key).join(',') === 'plan:c,mention:n1,plan:b,plan:a');
ok('the count covers every kind', unreadCount(mixed, new Set(['plan:c'])) === 3);

ok('the bell shows up to 99, then 99+', bellText(7) === '7' && bellText(99) === '99' && bellText(140) === '99+');

// read state in the browser, per person
const mem = new Map<string, string>();
const kv = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
saveRead('u1', new Set(['plan:a', 'plan:b']), kv);
ok('read state comes back for the same person', [...loadRead('u1', kv)].sort().join(',') === 'plan:a,plan:b');
ok('another person starts with nothing read', loadRead('u2', kv).size === 0);
mem.set(readKey('u3'), '{not json');
ok('a damaged entry reads as nothing read', loadRead('u3', kv).size === 0);
ok('without storage, nothing is read and nothing breaks', loadRead('u1', null).size === 0);

// opening a plan from the inbox
const seen: string[] = [];
requestPlan('plan-1'); // the ops room is not open yet
const off = onPlanRequest((id) => seen.push(id));
ok('a plan asked for before the ops room opens reaches it when it does', seen.join(',') === 'plan-1');
requestPlan('plan-2'); // the ops room is open
ok('a plan asked for while the ops room is open reaches it at once', seen.join(',') === 'plan-1,plan-2');
off();
const again: string[] = [];
const off2 = onPlanRequest((id) => again.push(id));
ok('each request is taken once', again.length === 0);
off2();

done();
