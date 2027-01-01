// Own index lane-week queue filter (#2048): needs attention is a week with no usable series among those
// shown, too few prices is a week with a thin series, usable is a week with a series that is not thin; needs
// attention and usable partition the rows, and a week can be both too few prices and usable.
import { ok, done } from './_ok';
import { filterIndexRows, type IndexCell, type IndexRowQueue } from '../../src/kernel/ownindex';

const cell = (thin: boolean) => ({ thin }) as IndexCell;
const rows = [
  { id: 'all-thin', by: { bid: cell(true), invoice: cell(true) } },
  { id: 'mixed', by: { bid: cell(true), invoice: cell(false) } },
  { id: 'usable', by: { bid: cell(false) } },
  { id: 'invoice-only-thin', by: { invoice: cell(true) } },
];
const ids = (q: IndexRowQueue, series?: Parameters<typeof filterIndexRows>[2]) => filterIndexRows(rows, q, series).map((r) => r.id);

ok('all keeps every row in order', ids('all').join() === 'all-thin,mixed,usable,invoice-only-thin');
ok('needs attention is no usable series among those shown', ids('attention').join() === 'all-thin,invoice-only-thin');
ok('too few prices is any thin series shown', ids('thin').join() === 'all-thin,mixed,invoice-only-thin');
ok('usable is any series that is not thin', ids('usable').join() === 'mixed,usable');
ok('needs attention and usable partition the rows', ids('attention').length + ids('usable').length === rows.length);
ok('a mixed week is both too few prices and usable', ids('thin').includes('mixed') && ids('usable').includes('mixed'));
ok('only the series shown count: bids alone', ids('attention', ['bid']).join() === 'all-thin,mixed,invoice-only-thin' && ids('usable', ['bid']).join() === 'usable');
ok('only the series shown count: invoices alone', ids('attention', ['invoice']).join() === 'all-thin,usable,invoice-only-thin' && ids('thin', ['invoice']).join() === 'all-thin,invoice-only-thin');
ok('an empty list stays empty in every queue', (['attention', 'thin', 'usable', 'all'] as const).every((q) => filterIndexRows([], q).length === 0));
done();
