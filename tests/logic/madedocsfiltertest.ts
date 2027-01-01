// Documents made queue filter (#1962): fields left blank is any missing field, complete is
// none, each kind queue is that kind whatever was left blank, and all keeps the order.
import { filterMadeDocs, type MadeQueue } from '../../src/kernel/docmake';
import { ok, done } from './_ok';

const docs = [
  { id: 'a', kind: 'LR' as const, missing: [] },
  { id: 'b', kind: 'LR' as const, missing: ['GSTIN'] },
  { id: 'c', kind: 'CHALLAN' as const, missing: [] },
  { id: 'd', kind: 'SI' as const, missing: ['Marks', 'Weight'] },
  { id: 'e', kind: 'PACKING' as const, missing: [] },
];
const ids = (q: MadeQueue) => filterMadeDocs(docs, q).map((d) => d.id).join();

ok('all shows every document in order', ids('all') === 'a,b,c,d,e');
ok('fields left blank is any missing field', ids('blank') === 'b,d');
ok('complete is no missing fields, never a blank one', ids('complete') === 'a,c,e');
ok('blank and complete partition the list', filterMadeDocs(docs, 'blank').length + filterMadeDocs(docs, 'complete').length === docs.length);
ok('lorry receipts are that kind, blank or complete', ids('LR') === 'a,b');
ok('delivery challans are that kind', ids('CHALLAN') === 'c');
ok('shipping instructions are that kind', ids('SI') === 'd');
ok('packing lists are that kind', ids('PACKING') === 'e');
ok('no documents filters to nothing', filterMadeDocs([], 'blank').length === 0);
done();
