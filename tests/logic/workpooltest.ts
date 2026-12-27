// The worker task pool, directly: with no Worker it runs tasks here; with a worker it dispatches and
// resolves by id; a crashing worker falls back to the main thread instead of losing the job.
import { ok, done } from './_ok';
import { createPool } from '../../src/kernel/work/pool';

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
const second = pool.runTask('add', 10, 1);
w.onerror!({ preventDefault: () => {} });
ok('a crashing worker falls back and still answers', (await second) === 11);
ok('after a crash the pool reports unavailable and terminates workers', !pool.available() && w.terminated);
ok('after a crash later tasks run here', (await pool.runTask('add', 1, 1)) === 2);
pool.workersOff();
ok('workersOff keeps the pool on the main thread', !pool.available() && (await pool.runTask('add', 3, 3)) === 6);
if (realWorker === undefined) delete g.Worker; else g.Worker = realWorker;

done();
