import { ok, done } from './_ok';
import { observeRecording, readRecording, ROBOT_ORDER_EXAMPLES } from '../../src/kernel/robotreplay';

const start = Date.UTC(2027, 0, 1);
const message = (robot: string, index: number, orderId?: string) => ({
  manufacturer: 'Practice', serialNumber: robot, headerId: index + 1,
  timestamp: new Date(start + index * 1000).toISOString(),
  agvPosition: { x: index, y: 0, theta: 0, mapId: 'sample' },
  ...(orderId === undefined ? {} : { orderId }),
});
const rows = [message('A', 0, 'job-1'), message('A', 1, 'job-1'), message('A', 2, '  '), message('A', 3),
  ...Array.from({ length: ROBOT_ORDER_EXAMPLES + 2 }, (_, i) => message('A', i + 4, `job-${i + 2}`)),
  message('B', 0, 'job-1'), message('B', 1, 'another')];
const rec = readRecording('sandbox', 'practice.json', JSON.stringify(rows), { sample: true });
const result = observeRecording('sandbox', rec);
const a = result.robots.find((r) => r.vehicle === 'Practice/A')!;
const b = result.robots.find((r) => r.vehicle === 'Practice/B')!;
ok('repeats are counted as messages but not distinct IDs; blank and missing IDs are excluded', a.orders.distinct === ROBOT_ORDER_EXAMPLES + 3 && a.orders.messages === ROBOT_ORDER_EXAMPLES + 4);
ok('the examples are bounded and follow first appearance', a.orders.examples.length === ROBOT_ORDER_EXAMPLES && a.orders.examples[0] === 'job-1' && a.orders.examples.at(-1) === `job-${ROBOT_ORDER_EXAMPLES}`);
ok('observations stay separate for each robot even when an ID is shared', b.orders.distinct === 2 && b.orders.messages === 2 && b.orders.examples.join(',') === 'job-1,another');
ok('a recording without order IDs reports no observations', observeRecording('sandbox', readRecording('sandbox', 'empty.json', JSON.stringify([message('C', 0)]))).robots[0].orders.distinct === 0);
let denied = false;
try { observeRecording('live', rec); } catch { denied = true; }
ok('recorded order observations remain unavailable in live', denied);
done();
