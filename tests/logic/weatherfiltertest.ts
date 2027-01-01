// Weather warned ahead queue filter (#1926): on our lanes is not idle, shipments due
// has one due through it, touches none is idle, under way and to come partition the
// warnings, and all keeps the order.
import { filterWarnings, type WarningQueue, type WarningView } from '../../src/kernel/weather';
import { ok, done } from './_ok';

const row = (key: string, idle: boolean, due: number, started: boolean): Pick<WarningView, 'due' | 'idle' | 'started'> & { key: string } => ({ key, idle, due: Array.from({ length: due }, () => ({}) as WarningView['due'][number]), started });
const list = [row('a', false, 2, true), row('b', false, 0, false), row('c', true, 0, true), row('d', false, 1, false)];
const keys = (q: WarningQueue) => filterWarnings(list, q).map((x) => x.key).join();

ok('all shows every warning in order', keys('all') === 'a,b,c,d');
ok('on our lanes is not idle', keys('lanes') === 'a,b,d');
ok('shipments due has one due through it', keys('due') === 'a,d');
ok('touches none is idle', keys('idle') === 'c');
ok('under way is started', keys('started') === 'a,c');
ok('to come is not started', keys('tocome') === 'b,d');
ok('under way and to come partition the warnings', filterWarnings(list, 'started').length + filterWarnings(list, 'tocome').length === list.length);
ok('no warnings filters to nothing', filterWarnings([], 'lanes').length === 0);
done();
