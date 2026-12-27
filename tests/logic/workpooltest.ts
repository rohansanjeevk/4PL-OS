// The worker task pool, directly: with no Worker it runs tasks here; with a worker it dispatches and
// resolves by id; a crashing worker falls back to the main thread instead of losing the job.
import { ok, done } from './_ok';
import { createPool, STOPPED } from '../../src/kernel/work/pool';

const tasks = {
  add: (a: number, b: number) => a + b,
  boom: () => { throw new Error('nope'); },
};

// no Worker: same answers, here
const g = globalThis as Record<string, unknown>;
const realWorker = g.Worker;
delete g.Worker;
const here = createPool(() => { throw new Error('must not spawn'); }, tasks);
ok('without a Worker the pool is unavailable and runs one at a time', !here.available() && here.parallel() === 1);
ok('without a Worker a task still answers', (await here.runTask('add', 2, 3)) === 5);
const said: unknown[] = [];
const slow = createPool(() => { throw new Error('must not spawn'); }, { count: async (n: number, step?: (v: unknown) => Promise<void>) => { for (let i = 1; i <= n; i++) await step!(i); return n; } });
ok('without a Worker a watched task reports too', (await slow.watchTask('count', [3], (v) => said.push(v)).done) === 3 && said.join() === '1,2,3');
const cut = slow.watchTask('count', [1e6], (v) => { if (v === 5) cut.stop(); });
ok('and can be stopped', (await cut.done.then(() => '', (e: Error) => e.message)) === STOPPED);
ok('without a Worker a failing task rejects with its error',
  await here.runTask('boom').then(() => false, (e: Error) => e.message === 'nope'));

// a fake worker: dispatch, resolve by id, then crash and fall back
class FakeWorker {
  static made: FakeWorker[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { preventDefault: () => void }) => void) | null = null;
  sent: { id: number; name: string; args: unknown[] }[] = [];
  terminated = false;
  constructor() { FakeWorker.made.push(this); }
  postMessage(m: { id: number; name: string; args: unknown[] }) { this.sent.push(m); }
  terminate() { this.terminated = true; }
}
g.Worker = FakeWorker;
const pool = createPool(() => new FakeWorker() as unknown as Worker, tasks);
ok('with a Worker the pool is available', pool.available() && pool.parallel() >= 1 && pool.parallel() <= 4);
const first = pool.runTask('add', 4, 5);
const w = FakeWorker.made[0];
ok('a task is dispatched to a worker with its name and arguments',
  !!w && w.sent.length === 1 && w.sent[0].name === 'add' && JSON.stringify(w.sent[0].args) === '[4,5]');
w.onmessage!({ data: { id: w.sent[0].id, ok: true, result: 9 } });
ok('the worker reply resolves the task', (await first) === 9);
// a watched task: what it reports on the way arrives, and stopping it ends its worker and leaves the pool working
const heard: unknown[] = [];
const third = pool.watchTask('add', [1, 2], (v) => heard.push(v));
ok('a watched task is marked as one', (w.sent[1] as { watch?: boolean }).watch === true);
w.onmessage!({ data: { id: w.sent[1].id, step: 'half' } });
w.onmessage!({ data: { id: w.sent[1].id, ok: true, result: 3 } });
ok('its reports arrive before its answer', (await third.done) === 3 && heard.join() === 'half');
const fourth = pool.watchTask('add', [1, 2], () => {});
fourth.stop();
ok('stopping one ends its worker and fails with that word', w.terminated && (await fourth.done.then(() => '', (e: Error) => e.message)) === STOPPED && pool.available());
const fifth = pool.runTask('add', 6, 6);
const w2 = FakeWorker.made[FakeWorker.made.length - 1];
ok('the next task gets a new worker', w2 !== w && w2.sent.length === 1);
w2.onmessage!({ data: { id: w2.sent[0].id, ok: true, result: 12 } });
ok('and answers', (await fifth) === 12);
const second = pool.runTask('add', 10, 1);
w2.onerror!({ preventDefault: () => {} });
ok('a crashing worker falls back and still answers', (await second) === 11);
ok('after a crash the pool reports unavailable and terminates workers', !pool.available() && w2.terminated);
ok('after a crash later tasks run here', (await pool.runTask('add', 1, 1)) === 2);
pool.workersOff();
ok('workersOff keeps the pool on the main thread', !pool.available() && (await pool.runTask('add', 3, 3)) === 6);
if (realWorker === undefined) delete g.Worker; else g.Worker = realWorker;

done();
