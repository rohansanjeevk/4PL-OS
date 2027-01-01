// Carrier desk bookings-to-decide queue filter (#2058): needs attention is planned after the
// required date or a leg with no carrier option, as each proposal card states; needs attention
// and ready-and-on-time partition the waiting bookings, and exactly on the required date is not late.
import { ok, done } from './_ok';
import { filterWaitingBookings, type WaitingBookingRow } from '../../src/kernel/bookingagent';

const row = (id: string, plannedDelivery: number, requiredAt: number, legs: number[]) =>
  ({ id, plannedDelivery, requiredAt, legs: legs.map((n) => ({ options: Array.from({ length: n }) })) }) satisfies WaitingBookingRow & { id: string };
const ready = row('a', 90, 100, [2, 1]);
const exactlyOnTime = row('b', 100, 100, [1]);
const late = row('c', 101, 100, [3]);
const noCarrier = row('d', 90, 100, [2, 0]);
const lateAndNoCarrier = row('e', 120, 100, [0]);
const rows = [ready, exactlyOnTime, late, noCarrier, lateAndNoCarrier];
const ids = (q: Parameters<typeof filterWaitingBookings>[1]) => filterWaitingBookings(rows, q).map((r) => r.id).join(',');

ok('all waiting is every booking, in order', ids('all') === 'a,b,c,d,e');
ok('needs attention is planned late or a leg with no carrier', ids('attention') === 'c,d,e');
ok('planned late is strictly after the required date', ids('late') === 'c,e');
ok('no carrier on a leg follows the per-leg options', ids('nocarrier') === 'd,e');
ok('ready and on time partitions with needs attention', ids('ready') === 'a,b' && filterWaitingBookings(rows, 'attention').length + filterWaitingBookings(rows, 'ready').length === rows.length);
ok('exactly on the required date is not late', !filterWaitingBookings(rows, 'late').includes(exactlyOnTime));
ok('an empty list stays empty in every queue', (['attention', 'late', 'nocarrier', 'ready', 'all'] as const).every((q) => filterWaitingBookings([], q).length === 0));

done();
