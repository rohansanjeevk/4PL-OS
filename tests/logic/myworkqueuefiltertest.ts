// My work open-with-me queue filter (#2062): needs attention is past its clock or due within
// 2 hours, on the same clock the header counts use; past, due within 2 hours and due later
// partition the list, and exactly now is due within 2 hours, not past.
import { ok, done } from './_ok';
import { filterMyWork, myWork, type MyWorkRow } from '../../src/kernel/work';

const H = 3600_000;
const now = 1_800_000_000_000;
const row = (id: string, state: MyWorkRow['state'], ackDueAt: number, resolveDueAt: number) => ({ id, state, ackDueAt, resolveDueAt }) satisfies MyWorkRow & { id: string };
// an open exception runs against its acknowledge clock, an acknowledged one against resolve
const past = row('a', 'open', now - H, now + 9 * H);
const dueNow = row('b', 'acknowledged', now - 9 * H, now);
const dueSoon = row('c', 'open', now + H, now + 9 * H);
const dueEdge = row('d', 'acknowledged', now - 9 * H, now + 2 * H);
const later = row('e', 'acknowledged', now - 9 * H, now + 9 * H);
const rows = [past, dueNow, dueSoon, dueEdge, later];
const ids = (q: Parameters<typeof filterMyWork>[1]) => filterMyWork(rows, q, now).map((r) => r.id).join(',');

ok('all open with me is every exception, in order', ids('all') === 'a,b,c,d,e');
ok('needs attention is past the clock or due within 2 hours', ids('attention') === 'a,b,c');
ok('past the clock follows the acknowledge clock while open', ids('past') === 'a');
ok('exactly now is due within 2 hours, not past', ids('duesoon') === 'b,c');
ok('exactly 2 hours away is due later', ids('later') === 'd,e');
ok('past, due within 2 hours and due later partition the list', filterMyWork(rows, 'past', now).length + filterMyWork(rows, 'duesoon', now).length + filterMyWork(rows, 'later', now).length === rows.length);
ok('not yet acknowledged is the open ones, whatever their clock', ids('unacked') === 'a,c');
ok('an empty list stays empty in every queue', (['attention', 'past', 'duesoon', 'unacked', 'later', 'all'] as const).every((q) => filterMyWork([], q, now).length === 0));

// the header counts are the same queues, so they can never disagree with the filter
const exc = rows.map((r) => ({ ...r, shipmentId: 's', rule: 'r', title: r.id, detail: '', severity: 'high' as const, legSeq: 1, openedAt: now - H, assignee: 'me', comments: [] }));
const w = myWork(exc, new Map(), new Set(), 'me', now);
ok('header past-the-clock count is the past queue', w.pastSla === filterMyWork(rows, 'past', now).length);
ok('header due-within-2-hours count is the due-soon queue', w.dueSoon === filterMyWork(rows, 'duesoon', now).length);

done();
