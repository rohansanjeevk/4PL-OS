// Exporter pack document differences queue filter (#2042): quantity is pieces and gross weight,
// value and terms is value and incoterm, parties is shipper and consignee, HS codes stands alone,
// by the same field each difference row states; the four queues partition the differences.
import { ok, done } from './_ok';
import { filterDifferences, type DifferenceQueue } from '../../src/kernel/exporter';
import type { FieldKey } from '../../src/kernel/docs';

const row = (field: FieldKey) => ({ field });
const rows = [row('pieces'), row('value'), row('shipper'), row('hsCodes'), row('grossWeightKg'), row('incoterm'), row('consignee')];
const fields = (q: DifferenceQueue) => filterDifferences(rows, q).map((x) => x.field);

ok('all keeps every difference in order', fields('all').join() === 'pieces,value,shipper,hsCodes,grossWeightKg,incoterm,consignee');
ok('quantity is pieces and gross weight', fields('quantity').join() === 'pieces,grossWeightKg');
ok('value and terms is value and incoterm', fields('terms').join() === 'value,incoterm');
ok('parties is shipper and consignee', fields('parties').join() === 'shipper,consignee');
ok('HS codes stands alone', fields('hs').join() === 'hsCodes');
ok('the four queues partition the differences', fields('quantity').length + fields('terms').length + fields('parties').length + fields('hs').length === rows.length);
ok('a quantity difference is never in the parties or HS queues', !fields('parties').includes('pieces') && !fields('hs').includes('grossWeightKg'));
ok('an empty list stays empty in every queue', (['quantity', 'terms', 'parties', 'hs', 'all'] as const).every((q) => filterDifferences([], q).length === 0));
done();
