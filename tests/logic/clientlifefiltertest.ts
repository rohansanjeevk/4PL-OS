// Client lifecycle queue filter (#1930): overdue governance has a review overdue,
// changes waiting has one proposed, needs attention is either or an overdue
// commitment, clear is none of them, and all keeps the order.
import { filterClients, type ClientLifeView, type ClientQueue } from '../../src/kernel/clientlife';
import { ok, done } from './_ok';

type Row = Pick<ClientLifeView, 'changes' | 'commitments' | 'due'> & { key: string };
const row = (key: string, overdue: boolean, waiting: boolean, overdueCi: boolean): Row => ({
  key,
  due: overdue ? [{ overdueDays: 3 } as ClientLifeView['due'][number]] : [{ overdueDays: 0 } as ClientLifeView['due'][number]],
  changes: waiting ? [{ status: 'proposed' } as ClientLifeView['changes'][number]] : [{ status: 'approved' } as ClientLifeView['changes'][number]],
  commitments: overdueCi ? [{ state: 'overdue' } as ClientLifeView['commitments'][number]] : [{ state: 'open' } as ClientLifeView['commitments'][number]],
});
const list = [row('a', true, false, false), row('b', false, true, false), row('c', false, false, true), row('d', false, false, false), row('e', true, true, false)];
const keys = (q: ClientQueue) => filterClients(list, q).map((x) => x.key).join();

ok('all shows every client in order', keys('all') === 'a,b,c,d,e');
ok('overdue governance has a review overdue', keys('overdue') === 'a,e');
ok('changes waiting has one proposed', keys('waiting') === 'b,e');
ok('needs attention is overdue, waiting or an overdue commitment', keys('attention') === 'a,b,c,e');
ok('clear is none of them', keys('clear') === 'd');
ok('needs attention and clear partition the clients', filterClients(list, 'attention').length + filterClients(list, 'clear').length === list.length);
ok('no clients filters to nothing', filterClients([], 'attention').length === 0);
done();
