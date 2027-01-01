// Customs papers import queue filter (#2050): needs attention is a required gap still open, no papers yet is
// the 'none' gap, asked waiting is a request out, ready is no required gap; needs attention and ready
// partition the imports, and an optional gap alone never makes an import need attention.
import { ok, done } from './_ok';
import { filterReadyRows, type ReadyRowQueue } from '../../src/kernel/customsready';

const rows = [
  { id: 'none', ready: false, gaps: [{ kind: 'none' as const }], waiting: [] },
  { id: 'missing-asked', ready: false, gaps: [{ kind: 'missing' as const }], waiting: [{}] },
  { id: 'differs', ready: false, gaps: [{ kind: 'differs' as const }], waiting: [] },
  { id: 'optional-only', ready: true, gaps: [{ kind: 'certificate' as const }], waiting: [] },
  { id: 'ready', ready: true, gaps: [], waiting: [] },
];
const ids = (q: ReadyRowQueue) => filterReadyRows(rows, q).map((r) => r.id);

ok('all keeps every import in order', ids('all').join() === 'none,missing-asked,differs,optional-only,ready');
ok('needs attention is a required gap still open', ids('attention').join() === 'none,missing-asked,differs');
ok('no papers yet is the none gap', ids('none').join() === 'none');
ok('asked, waiting is a request out', ids('waiting').join() === 'missing-asked');
ok('ready includes an optional gap alone', ids('ready').join() === 'optional-only,ready');
ok('needs attention and ready partition the imports', ids('attention').length + ids('ready').length === rows.length);
ok('no papers yet sits inside needs attention', ids('none').every((id) => ids('attention').includes(id)));
ok('an empty list stays empty in every queue', (['attention', 'none', 'waiting', 'ready', 'all'] as const).every((q) => filterReadyRows([], q).length === 0));
done();
