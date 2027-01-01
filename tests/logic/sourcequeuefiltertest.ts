// Data sources queue filter (#2034): needs attention is an input with no live feed yet
// (simulated or manual), by the same kind each row states; the four kind queues partition the list.
import { ok, done } from './_ok';
import { SOURCE_MAP, filterSources, type SourceKind } from '../../src/kernel/sourcemap';

const r = (area: string, kind: SourceKind) => ({ area, kind });
const rows = [r('A', 'simulated'), r('B', 'manual'), r('C', 'connected'), r('D', 'ai'), r('E', 'simulated')];
const areas = (q: Parameters<typeof filterSources>[1]) => filterSources(rows, q).map((x) => x.area).join();

ok('all keeps every input in order', areas('all') === 'A,B,C,D,E');
ok('needs attention is exactly the simulated and manual inputs', areas('attention') === 'A,B,E');
ok(
  'simulated, manual, connected and AI partition the list',
  areas('simulated') === 'A,E' &&
    areas('manual') === 'B' &&
    areas('connected') === 'C' &&
    areas('ai') === 'D' &&
    filterSources(rows, 'simulated').length + filterSources(rows, 'manual').length + filterSources(rows, 'connected').length + filterSources(rows, 'ai').length === rows.length,
);
ok('a connected or AI input is never in needs attention', !areas('attention').includes('C') && !areas('attention').includes('D'));
ok('the real source map partitions the same way', filterSources(SOURCE_MAP, 'simulated').length + filterSources(SOURCE_MAP, 'manual').length + filterSources(SOURCE_MAP, 'connected').length + filterSources(SOURCE_MAP, 'ai').length === SOURCE_MAP.length && filterSources(SOURCE_MAP, 'attention').length === filterSources(SOURCE_MAP, 'simulated').length + filterSources(SOURCE_MAP, 'manual').length);
ok('an empty list stays empty in every queue', (['attention', 'simulated', 'manual', 'connected', 'ai', 'all'] as const).every((q) => filterSources([], q).length === 0));
done();
