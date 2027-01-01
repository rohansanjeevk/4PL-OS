// The My latest alerts queue filter (#2014): queues follow the status each alert row states, and
// the four status queues partition the list.
import { ok, done } from './_ok';
import { filterMyAlerts, type MyAlert, type MyAlertQueue } from '../../src/kernel/alertsettings';

const rows: Pick<MyAlert, 'id' | 'status'>[] = [
  { id: 'a', status: 'failed' },
  { id: 'b', status: 'held' },
  { id: 'c', status: 'waiting' },
  { id: 'd', status: 'sent' },
  { id: 'e', status: 'held' },
];
const ids = (q: MyAlertQueue) => filterMyAlerts(rows, q).map((a) => a.id).join(',');

ok('all shows every alert', ids('all') === 'a,b,c,d,e');
ok('failed is only the failed alert', ids('failed') === 'a');
ok('held is the held, not sent alerts', ids('held') === 'b,e');
ok('waiting is only the quiet-hours alert', ids('waiting') === 'c');
ok('sent is only the sent alert', ids('sent') === 'd');
ok('a held alert is never in the sent queue', !filterMyAlerts(rows, 'sent').some((a) => a.id === 'b'));
ok('the status queues partition the list', (['failed', 'held', 'waiting', 'sent'] as const).reduce((n, q) => n + filterMyAlerts(rows, q).length, 0) === rows.length);
ok('no failed alert means an empty failed queue', filterMyAlerts([{ id: 'x', status: 'sent' }], 'failed').length === 0);
ok('an empty list stays empty in every queue', (['failed', 'held', 'waiting', 'sent', 'all'] as const).every((q) => filterMyAlerts([], q).length === 0));
done();
