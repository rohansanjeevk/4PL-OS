// Master data items queue filter (#2066): needs attention is no package size or no gross weight;
// needs attention and size-and-weight-on-file partition the list.
import { ok, done } from './_ok';
import { filterProducts, type Product } from '../../src/kernel/product';

type Row = Pick<Product, 'l' | 'w' | 'h' | 'grossKg' | 'maxStack' | 'thisSideUp' | 'fragile'> & { id: string };
const complete = { id: 'a', l: 0.5, w: 0.4, h: 0.3, grossKg: 2, maxStack: 4 } satisfies Row;
const noSize = { id: 'b', grossKg: 2 } satisfies Row;
const noWeight = { id: 'c', l: 0.5, w: 0.4, h: 0.3, fragile: true } satisfies Row;
const neither = { id: 'd', maxStack: 1 } satisfies Row;
const partial = { id: 'e', l: 0.5, grossKg: 1, thisSideUp: true } satisfies Row;
const rows = [complete, noSize, noWeight, neither, partial];
const ids = (q: Parameters<typeof filterProducts>[1]) => filterProducts(rows, q).map((r) => r.id).join(',');

ok('all items is every item, in order', ids('all') === 'a,b,c,d,e');
ok('needs attention is no size or no weight', ids('attention') === 'b,c,d,e');
ok('no size follows the size each row states, a partial size counts as none', ids('nosize') === 'b,d,e');
ok('no weight, whichever size is on file', ids('noweight') === 'c,d');
ok('handling marked is fragile, this side up or not for stacking', ids('handling') === 'c,d,e');
ok('size and weight on file is the rest', ids('complete') === 'a');
ok('needs attention and complete partition the list', filterProducts(rows, 'attention').length + filterProducts(rows, 'complete').length === rows.length);
ok('an item can be both no size and no weight', ids('nosize').includes('d') && ids('noweight').includes('d'));
ok('an empty list stays empty in every queue', (['attention', 'nosize', 'noweight', 'handling', 'complete', 'all'] as const).every((q) => filterProducts([], q).length === 0));

done();
