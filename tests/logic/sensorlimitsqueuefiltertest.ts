// The cargo sensor limits by-client queue filter (#1982): each queue holds the clients whose limits judge that
// reading, by the same fields each row states; a grace period on its own judges nothing.
import { ok, done } from './_ok';
import { filterClientLimits, type ClientLimitsQueue, type SensorLimits } from '../../src/kernel/sensors';

const rows: [string, SensorLimits][] = [
  ['VEL', { tempMinC: 2, tempMaxC: 8 }],
  ['KES', { tempMaxC: 25, humidityMaxPct: 60 }],
  ['MAR', { shockMaxG: 3 }],
  ['AUR', { doorAlarm: true }],
  ['ZED', { lightMaxLux: 50, graceMin: 30 }],
  ['GRA', { graceMin: 30 }],
];
const ids = (q: ClientLimitsQueue) => filterClientLimits(rows, q).map(([id]) => id).join(',');

ok('all clients shows every row', ids('all') === 'VEL,KES,MAR,AUR,ZED,GRA');
ok('temperature is a lowest or a highest temperature', ids('temp') === 'VEL,KES');
ok('humidity is a humidity limit', ids('humidity') === 'KES');
ok('shock is a shock limit', ids('shock') === 'MAR');
ok('door or light is a door alarm or a light limit', ids('door') === 'AUR,ZED');
ok('a client can be in more than one queue', ids('temp').includes('KES') && ids('humidity').includes('KES'));
ok('a grace period on its own is in no queue but all', (['temp', 'humidity', 'shock', 'door'] as const).every((q) => !ids(q).includes('GRA')));
ok('an empty list stays empty in every queue', (['temp', 'humidity', 'shock', 'door', 'all'] as const).every((q) => filterClientLimits([], q).length === 0));
done();
