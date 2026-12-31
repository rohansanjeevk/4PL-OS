// Documents differences queue filter (#1888): to settle is not yet decided (the header
// count's meaning), settled carries a person's decision, and all keeps the order.
import { filterMismatches, type Mismatch } from '../../src/kernel/docs';
import { ok, done } from './_ok';

const diff = (key: string, decided?: Mismatch['decided']) => ({ key, decided });
const settled = { right: 'document' as const, by: 'a person', at: 1 };
const list = [diff('open-1'), diff('settled-1', settled), diff('open-2'), diff('settled-2', { ...settled, right: 'booking' as const })];
const keys = (q: Parameters<typeof filterMismatches>[1]) => filterMismatches(list, q).map((x) => x.key).join();

ok('all shows every difference in order', keys('all') === 'open-1,settled-1,open-2,settled-2');
ok('to settle is undecided only', keys('to-settle') === 'open-1,open-2');
ok('settled is decided only, either way', keys('settled') === 'settled-1,settled-2');
ok('the queues partition the differences', filterMismatches(list, 'to-settle').length + filterMismatches(list, 'settled').length === list.length);
ok('no differences filters to nothing', filterMismatches([], 'to-settle').length === 0);
done();
