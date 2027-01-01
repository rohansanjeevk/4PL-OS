// The Cost of lateness queue filter (#2004): needs attention and costs set partition the client and
// site rows by the same set/nothing-set fact each row states.
import { ok, done } from './_ok';
import { filterLatenessRows, type LatenessQueue, type Setting } from '../../src/kernel/lateness';

const set: Setting = { perDay: 12000, by: 'someone', at: 1 };
const rows = [{ id: 'client-set', cur: set }, { id: 'client-unset' }, { id: 'site-set', cur: { stockoutPerLineDay: 1500, by: 'someone', at: 2 } }, { id: 'site-unset', cur: undefined }];
const ids = (q: LatenessQueue) => filterLatenessRows(rows, q).map((r) => r.id).join(',');

ok('all shows every client and site', ids('all') === 'client-set,client-unset,site-set,site-unset');
ok('needs attention is the rows with nothing set', ids('attention') === 'client-unset,site-unset');
ok('costs set is the rows with an entry held', ids('set') === 'client-set,site-set');
ok('needs attention and costs set partition the rows', filterLatenessRows(rows, 'attention').length + filterLatenessRows(rows, 'set').length === rows.length);
ok('a row with nothing set is never in the costs-set queue', !filterLatenessRows(rows, 'set').some((r) => !r.cur));
ok('a list with everything set has an empty needs-attention queue', filterLatenessRows([{ cur: set }], 'attention').length === 0);
ok('an empty list stays empty in every queue', (['attention', 'set', 'all'] as const).every((q) => filterLatenessRows([], q).length === 0));
done();
