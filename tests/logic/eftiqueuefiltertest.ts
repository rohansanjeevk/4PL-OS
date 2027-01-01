// EU freight data set element queue filter (#2080): needs attention is every missing element, noted is
// a missing element with the reason said, present is every element with a value; needs attention and
// present partition the list, by the same value and note each row states.
import { ok, done } from './_ok';
import { filterEftiRows, type EftiRow } from '../../src/kernel/etrade';

const r = (id: string, value: EftiRow['value'], note?: string) => ({ id, value, ...(note ? { note } : {}) });
const rows = [r('eFTI51', 'Practice Supplier Co.'), r('eFTI58', null, 'The papers are not read for the address'), r('eFTI68', null), r('eFTI47', 0), r('eFTI620', null, 'Not recorded with the vehicle')];
const ids = (q: Parameters<typeof filterEftiRows>[1]) => filterEftiRows(rows, q).map((x) => x.id).join();

ok('all keeps every element in order', ids('all') === rows.map((x) => x.id).join());
ok('needs attention is exactly the missing elements', ids('attention') === 'eFTI58,eFTI68,eFTI620');
ok('noted is the missing elements with a reason said', ids('noted') === 'eFTI58,eFTI620');
ok('present is every element with a value, zero included', ids('present') === 'eFTI51,eFTI47');
ok('needs attention and present partition the list', filterEftiRows(rows, 'attention').length + filterEftiRows(rows, 'present').length === rows.length);
ok('a noted element is always in needs attention, never present', filterEftiRows(rows, 'noted').every((x) => filterEftiRows(rows, 'attention').includes(x) && !filterEftiRows(rows, 'present').includes(x)));
ok('a data set with nothing missing has an empty needs-attention queue', filterEftiRows(rows.filter((x) => x.value != null), 'attention').length === 0);
ok('an empty list stays empty in every queue', (['attention', 'noted', 'present', 'all'] as const).every((q) => filterEftiRows([], q).length === 0));
done();
