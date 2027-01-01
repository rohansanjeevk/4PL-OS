// Connectors sync-log queue filter (#1922): needs attention is a failed run or one
// with records refused (the full refused count where kept), test and real partition
// the runs, and all keeps the order.
import { filterSyncRuns, type SyncQueue } from '../../src/kernel/connectors';
import { ok, done } from './_ok';

const row = (key: string, test: boolean, error: string | undefined, refused: number, refusedCount?: number) => ({
  key, test, error, refused: Array.from({ length: refused }, (_, i) => ({ row: i + 2, msg: 'no' })), refusedCount,
});
const list = [
  row('a', false, 'down', 0),
  row('b', false, undefined, 2),
  row('c', true, undefined, 0),
  row('d', false, undefined, 0),
  row('e', true, undefined, 0, 3),
];
const keys = (q: SyncQueue) => filterSyncRuns(list, q).map((x) => x.key).join();

ok('all shows every run in order', keys('all') === 'a,b,c,d,e');
ok('needs attention is failed or records refused', keys('attention') === 'a,b,e');
ok('failed is only runs with an error', keys('failed') === 'a');
ok('records refused uses the full refused count', keys('refused') === 'b,e');
ok('test runs are only test runs', keys('test') === 'c,e');
ok('real syncs are only real syncs', keys('real') === 'a,b,d');
ok('test and real partition the runs', filterSyncRuns(list, 'test').length + filterSyncRuns(list, 'real').length === list.length);
ok('no runs filters to nothing', filterSyncRuns([], 'attention').length === 0);
done();
