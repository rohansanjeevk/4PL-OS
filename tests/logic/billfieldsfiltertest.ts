// The bill fields queue filter (#2020): missing is every field with no value held, held is the rest.
import { ok, done } from './_ok';
import { filterBillFields, type BillFieldQueue } from '../../src/kernel/etrade';

const fields: { key: string; value: string | null }[] = [
  { key: 'number', value: 'BL123' },
  { key: 'shipper', value: null },
  { key: 'consignee', value: 'Acme' },
  { key: 'notify', value: null },
];
const keys = (q: BillFieldQueue) => filterBillFields(fields, q).map((f) => f.key).join(',');

ok('all shows every field', keys('all') === 'number,shipper,consignee,notify');
ok('missing is only the fields nobody holds', keys('missing') === 'shipper,notify');
ok('held is only the fields with a value', keys('held') === 'number,consignee');
ok('missing and held partition the list', filterBillFields(fields, 'missing').length + filterBillFields(fields, 'held').length === fields.length);
ok('an empty list stays empty in every queue', (['missing', 'held', 'all'] as const).every((q) => filterBillFields([], q).length === 0));
done();
