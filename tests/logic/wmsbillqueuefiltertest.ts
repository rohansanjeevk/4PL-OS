// Warehouse bill lines queue filter (#2036): handling is receiving and putaway plus picking and
// dispatch, by the same kind each line states; the four kind queues partition the lines.
import { ok, done } from './_ok';
import { filterBillLines, type WmsBillLine } from '../../src/kernel/wms';

const l = (what: WmsBillLine['what'], label: string) => ({ what, label });
const lines = [l('storage', 'Storage A'), l('storage', 'Storage B'), l('task', 'Labelling'), l('inbound', 'Receiving and putaway'), l('outbound', 'Picking and dispatch'), l('minimum', 'Minimum monthly charge top-up')];
const labels = (q: Parameters<typeof filterBillLines>[1]) => filterBillLines(lines, q).map((x) => x.label).join();

ok('all keeps every line in order', labels('all') === lines.map((x) => x.label).join());
ok('storage is exactly the storage lines', labels('storage') === 'Storage A,Storage B');
ok('handling is receiving and putaway plus picking and dispatch', labels('handling') === 'Receiving and putaway,Picking and dispatch');
ok('tasks and the minimum top-up are their own queues', labels('task') === 'Labelling' && labels('minimum') === 'Minimum monthly charge top-up');
ok('the four kind queues partition the lines', (['storage', 'handling', 'task', 'minimum'] as const).reduce((n, q) => n + filterBillLines(lines, q).length, 0) === lines.length);
ok('a bill with no top-up has an empty minimum queue', filterBillLines(lines.filter((x) => x.what !== 'minimum'), 'minimum').length === 0);
ok('an empty list stays empty in every queue', (['storage', 'handling', 'task', 'minimum', 'all'] as const).every((q) => filterBillLines([], q).length === 0));
done();
