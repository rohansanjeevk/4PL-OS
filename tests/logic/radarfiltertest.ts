// Radar disruption queue filter (#1928): needs attention is critical, a shipment
// with no carrier word yet, or a shipment that would go late; none of ours has no
// affected shipment, and all keeps the order.
import { filterIncidents, type IncidentQueue } from '../../src/kernel/radar';
import { ok, done } from './_ok';

const row = (key: string, severity: 'low' | 'medium' | 'high' | 'critical', unadvised: number, newlyLate: number, affected: number) => ({
  key,
  severity,
  unadvised,
  newlyLate,
  affected: Array.from({ length: affected }, (_, i) => ({ sid: `${key}-${i}` })),
});
const list = [
  row('a', 'critical', 0, 0, 0),
  row('b', 'high', 2, 0, 3),
  row('c', 'medium', 0, 1, 2),
  row('d', 'low', 0, 0, 0),
  row('e', 'high', 0, 0, 4),
];
const keys = (q: IncidentQueue) => filterIncidents(list, q).map((x) => x.key).join();

ok('all shows every disruption in order', keys('all') === 'a,b,c,d,e');
ok('needs attention is critical, unadvised or would go late', keys('attention') === 'a,b,c');
ok('critical is only critical disruptions', keys('critical') === 'a');
ok('no carrier word yet uses the unadvised count', keys('unadvised') === 'b');
ok('would go late uses the newly late count', keys('late') === 'c');
ok('none of ours has no affected shipment', keys('none') === 'a,d');
ok('needs attention and the rest partition the list', filterIncidents(list, 'attention').length + list.filter((x) => !filterIncidents(list, 'attention').includes(x)).length === list.length);
ok('no disruptions filters to nothing', filterIncidents([], 'attention').length === 0);
done();
