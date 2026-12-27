// The one clock (#1378): set, running or still, put back, and refused on the live workspace.
import { ok, done } from './_ok';
import { ClockRefused, clockState, clockWorkspace, liveClockRefusal, now, onClock, realTime, resetClock, setClock } from '../../src/kernel/clock';

const D = 864e5;
const real = () => realTime();

clockWorkspace('sandbox');
resetClock();
ok('unset, the clock is the real time', Math.abs(now() - real()) < 1000);
ok('unset, the state says so', clockState().set === false);

let heard = 0;
const off = onClock(() => heard++);

const march = Date.UTC(2027, 2, 1, 9);
setClock(march, { running: false });
ok('a still clock reads the time it was set to', now() === march);
ok('the state says it is set, and to what', (() => { const c = clockState(); return c.set && c.at === march && !c.running; })());
ok('listeners hear it set', heard === 1);

setClock(march);
const a = now();
const until = real() + 25;
while (real() < until) { /* let real time pass */ }
const b = now();
ok('a running clock moves on from the time it was set to', a >= march && b > a && b - march < 5000, `${a - march} ${b - march}`);

ok('a set clock in the sandbox does not refuse a write', liveClockRefusal('sandbox') === null);
ok('a set clock refuses a write on live', typeof liveClockRefusal('live') === 'string');

clockWorkspace('live');
ok('entering live puts the real clock back', clockState().set === false && Math.abs(now() - real()) < 1000);
let refused: unknown = null;
try {
  setClock(Date.UTC(2026, 11, 20), { running: false });
} catch (e) {
  refused = e;
}
ok('setting the clock on live is refused in code', refused instanceof ClockRefused);
ok('and the clock stays real after the refusal', clockState().set === false);
ok('live with the real clock writes', liveClockRefusal('live') === null);

clockWorkspace('sandbox');
setClock(Date.UTC(2026, 11, 20) - 30 * D, { running: false });
ok('back in the sandbox the clock can be set again', now() === Date.UTC(2026, 11, 20) - 30 * D);
let bad: unknown = null;
try {
  setClock(Number.NaN);
} catch (e) {
  bad = e;
}
ok('a clock set to no date is refused', bad instanceof RangeError);
resetClock();
ok('put back, it is the real time again', clockState().set === false && Math.abs(now() - real()) < 1000);
off();
done();
