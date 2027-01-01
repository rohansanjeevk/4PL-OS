// The dispute pack evidence queue filter (#2018): queues follow the missing, proof-of-delivery and
// passage facts each line states; not-held and complete partition the list.
import { ok, done } from './_ok';
import { filterPackLines, type PackLine, type PackLineQueue } from '../../src/kernel/dispute';

type Row = Pick<PackLine, 'missing' | 'passage' | 'pod'> & { n: number };

const rows: Row[] = [
  { n: 1, missing: ['the gate time'], pod: undefined, passage: undefined },
  { n: 2, missing: [], pod: { signedBy: 'A' }, passage: undefined },
  { n: 3, missing: [], pod: undefined, passage: { text: 'x', doc: 'd' } },
  { n: 4, missing: ['a shipment'], pod: { signedBy: 'B' }, passage: { text: 'y', doc: 'd' } },
] as unknown as Row[];
const ns = (q: PackLineQueue) => filterPackLines(rows, q).map((l) => l.n).join(',');

ok('all shows every line', ns('all') === '1,2,3,4');
ok('not held is only lines with something missing', ns('attention') === '1,4');
ok('complete is only lines with nothing missing', ns('complete') === '2,3');
ok('proof of delivery is only lines holding it', ns('pod') === '2,4');
ok('contract passage is only lines holding one', ns('passage') === '3,4');
ok('a line with missing evidence is never complete', !filterPackLines(rows, 'complete').some((l) => l.n === 1));
ok('not-held and complete partition the list', filterPackLines(rows, 'attention').length + filterPackLines(rows, 'complete').length === rows.length);
ok('an empty list stays empty in every queue', (['attention', 'complete', 'pod', 'passage', 'all'] as const).every((q) => filterPackLines([], q).length === 0));
done();
