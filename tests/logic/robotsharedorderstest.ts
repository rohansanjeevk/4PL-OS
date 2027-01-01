import { ok, done } from './_ok';
import { readRecording } from '../../src/kernel/robotreplay';
import { sharedRobotOrders, SHARED_ROBOT_ORDER_LIMIT } from '../../src/kernel/robotsharedorders';

const base = Date.UTC(2027, 0, 1);
const message = (robot: string, index: number, orderId?: string) => ({
  manufacturer: 'Practice', serialNumber: robot, headerId: index + 1,
  timestamp: new Date(base + index * 1000).toISOString(),
  agvPosition: { x: index, y: 0, theta: 0, mapId: 'floor' },
  ...(orderId === undefined ? {} : { orderId }),
});
const ids = Array.from({ length: SHARED_ROBOT_ORDER_LIMIT + 2 }, (_, i) => `order-${String(i).padStart(2, '0')}`);
const data = [...ids.map((id, i) => message('A', i, id)), ...ids.map((id, i) => message('B', i, id)),
  message('A', 20, ids[0]), message('A', 21, 'only-A'), message('B', 20, ' '), message('C', 0)];
const rec = readRecording('sandbox', 'sample.json', JSON.stringify(data), { sample: true });
const shared = sharedRobotOrders('sandbox', rec);
ok('each repeated ID is counted once even with repeated messages from one robot', shared.total === ids.length);
ok('the list is bounded and sorted, and each row identifies distinct robots', shared.rows.length === SHARED_ROBOT_ORDER_LIMIT && shared.rows[0].id === ids[0] && shared.rows[0].robots.join(',') === 'Practice/A,Practice/B');
ok('IDs seen on only one robot, blanks and missing IDs are not reported', !shared.rows.some((r) => r.id === 'only-A' || !r.id));
ok('a recording with one robot has no shared ID values', sharedRobotOrders('sandbox', readRecording('sandbox', 'single', JSON.stringify([message('A', 0, 'x'), message('A', 1, 'x')]))).total === 0);
let denied = false;
try { sharedRobotOrders('live', rec); } catch { denied = true; }
ok('shared robot observations cannot be requested in live', denied);
done();
