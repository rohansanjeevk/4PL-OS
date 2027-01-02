// Weather-warning operator summary (#2296): recorded warnings only, complete counts.
import { ok, done } from './_ok';
import { OTHER_DEFINITIONS, weatherSummary } from '../../src/kernel/metrics';

const v = (level: 'yellow' | 'orange' | 'red', started: boolean, idle: boolean, due: string[] = []) => ({ w: { level }, started, idle, due: due.map((sid) => ({ sid })) });
const s = weatherSummary([
  v('red', true, false, ['a', 'b']),
  v('orange', false, false, ['b', 'c']),
  v('orange', false, true),
  v('yellow', true, true),
]);
ok('counts by level', s.total === 4 && s.red === 1 && s.orange === 2 && s.yellow === 1);
ok('counts by timing', s.started === 2 && s.toCome === 2);
ok('counts by reach', s.onLanes === 2 && s.idle === 2);
ok('a shipment due through two warnings counts once', s.dueShipments === 3);
const empty = weatherSummary([]);
ok('none recorded is all zeroes', empty.total === 0 && empty.red === 0 && empty.started === 0 && empty.onLanes === 0 && empty.dueShipments === 0);
ok('the figure is defined once, with no forecast or delay added', /recorded weather warning/i.test(OTHER_DEFINITIONS.weatherSummary?.definition ?? '') && /forecasts nothing, adds no delay/i.test(OTHER_DEFINITIONS.weatherSummary?.definition ?? ''));
done();
