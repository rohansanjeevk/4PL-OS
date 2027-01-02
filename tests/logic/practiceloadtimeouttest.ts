import { ok, done } from './_ok';
import { withPracticeLoadTimeout, type PracticeLoadSchedule } from '../../src/kernel/practiceloadtimeout';

let expire = () => {};
let cancels = 0;
const schedule: PracticeLoadSchedule = (fn) => { expire = fn; return () => { cancels++; }; };
const fast = await withPracticeLoadTimeout(Promise.resolve('sample'), schedule);
ok('a completed sample is returned and its timer is cleared', fast === 'sample' && cancels === 1);
let finish = (_: string) => {};
const pending = new Promise<string>((resolve) => { finish = resolve; });
const waited = withPracticeLoadTimeout(pending, schedule);
expire();
let shown = 'waiting';
await waited.then((value) => { shown = value; }, () => { shown = 'unavailable'; });
finish('late sample');
await Promise.resolve();
await Promise.resolve();
ok('a stalled sample times out, clears its timer and cannot later replace the result', shown === 'unavailable' && cancels === 2);
let failed = false;
try { await withPracticeLoadTimeout(Promise.reject(new Error('failure')), schedule); } catch { failed = true; }
ok('a rejected sample also clears its timer', failed && cancels === 3);
done();
