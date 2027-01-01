// Weekly digest line queue filter (#2038): needs attention is the warning lines, good news the ok
// lines, other the rest, by the same tone each line states; the three queues partition the digest.
import { ok, done } from './_ok';
import { filterDigestItems, type DigestItem } from '../../src/kernel/digest';

const line = (key: string, tone?: DigestItem['tone']): DigestItem => ({ key, text: key, tab: 'tree', tone });
const lines = [line('late', 'warn'), line('ontime', 'ok'), line('cost'), line('dq', 'warn'), line('tree', 'ok')];
const keys = (q: Parameters<typeof filterDigestItems>[1]) => filterDigestItems(lines, q).map((x) => x.key);

ok('all keeps every line in order', keys('all').join() === 'late,ontime,cost,dq,tree');
ok('needs attention is exactly the warning lines', keys('attention').join() === 'late,dq');
ok('good news is exactly the ok lines', keys('good').join() === 'ontime,tree');
ok('other lines are the ones with no tone', keys('other').join() === 'cost');
ok('the three queues partition the digest', keys('attention').length + keys('good').length + keys('other').length === lines.length);
ok('a warning line is never in good news or other', !keys('good').includes('late') && !keys('other').includes('late'));
ok('an empty list stays empty in every queue', (['attention', 'good', 'other', 'all'] as const).every((q) => filterDigestItems([], q).length === 0));
done();
