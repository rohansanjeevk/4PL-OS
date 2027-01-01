// Portal warehouse notices queue filter (#2032): needs attention is a pallet difference, by the same
// differences each row states; the three status queues partition the list.
import { ok, done } from './_ok';
import { filterNotices } from '../../src/kernel/wms';

const n = (ref: string, status: 'expected' | 'received' | 'stored', diffs = 0) => ({ ref, status, differences: Array.from({ length: diffs }, (_, i) => ({ sku: `S${i}`, expected: 2, received: 1 })) });
const notices = [n('A', 'expected'), n('B', 'received', 1), n('C', 'stored'), n('D', 'stored', 2), n('E', 'received')];
const refs = (q: Parameters<typeof filterNotices>[1]) => filterNotices(notices, q).map((x) => x.ref).join();

ok('all keeps every notice in order', refs('all') === 'A,B,C,D,E');
ok('needs attention is exactly the notices with a difference', refs('attention') === 'B,D');
ok('expected, being put away and stored partition the list', refs('expected') === 'A' && refs('received') === 'B,E' && refs('stored') === 'C,D' && filterNotices(notices, 'expected').length + filterNotices(notices, 'received').length + filterNotices(notices, 'stored').length === notices.length);
ok('a stored notice with a difference is in both its status queue and needs attention', refs('stored').includes('D') && refs('attention').includes('D'));
ok('an empty list stays empty in every queue', (['attention', 'expected', 'received', 'stored', 'all'] as const).every((q) => filterNotices([], q).length === 0));
done();
