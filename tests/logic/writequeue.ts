import { WriteQueue } from '../../src/kernel/store';
import { ok, done } from './_ok';

const delays: number[] = [];
const calls: string[] = [];
const queue = new WriteQueue({
  mode: 'shared',
  subscribe: () => () => {},
  async set() {
    calls.push('set');
    throw { code: 'resource_exhausted' };
  },
  async del() { calls.push('delete'); },
});
queue.onFatal = (error) => calls.push(error.code);

// Record each backoff without waiting for real time. Restore the timer before assertions.
const original = globalThis.setTimeout;
let failure: unknown;
try {
  globalThis.setTimeout = ((resume: () => void, ms: number) => {
    delays.push(ms);
    queueMicrotask(resume);
  }) as unknown as typeof setTimeout;
  const write = queue.put('events/test', {}).catch((error: unknown) => { failure = error; });
  const remove = queue.remove('events/test');
  await Promise.all([write, remove]);
} finally {
  globalThis.setTimeout = original;
}

ok('six attempts precede one failure and the queued delete',
  calls.join(',') === 'set,set,set,set,set,set,unavailable,delete');
ok('only the five retries wait', delays.length === 5, String(delays.length));
ok('each retry keeps its exponential delay and jitter', delays.every((ms, i) => {
  const base = 600 * 2 ** i;
  return ms >= base && ms < 2 * base;
}));
ok('the caller receives the exhausted write error', (failure as { code?: string } | undefined)?.code === 'unavailable');
ok('the queue drains after the delete', queue.pending === 0);
done();
