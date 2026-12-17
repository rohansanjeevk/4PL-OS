import { connect } from '../../src/kernel/store';
import { ok, done } from './_ok';

const timers = new Map<number, () => void>();
let next = 0;
const page = Object.assign(new EventTarget(), {
  setTimeout(fn: () => void) {
    timers.set(++next, fn);
    return next;
  },
  clearTimeout(id: number) { timers.delete(id); },
});
const runTimers = () => {
  for (const [id, fn] of timers) {
    timers.delete(id);
    fn();
  }
};
let saved = '{}';
let writes = 0;
const storage = {
  getItem: () => saved,
  setItem(_key: string, value: string) {
    saved = value;
    writes++;
  },
};

const previous = ['window', 'localStorage'].map((key) => ({
  key, descriptor: Object.getOwnPropertyDescriptor(globalThis, key),
}));
try {
  Object.defineProperty(globalThis, 'window', { configurable: true, value: page });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  const backend = await connect();
  const hide = () => page.dispatchEvent(new Event('pagehide'));
  const path = 'events/example';
  await backend.set(path, { revision: 1 });
  await backend.set(path, { revision: 2 });
  ok('local writes remain batched', writes === 0);
  hide();
  ok('leaving immediately saves the latest change', JSON.parse(saved)[path]?.revision === 2);
  runTimers();
  hide();
  ok('neither a stale timer nor a clean page writes again', writes === 1);
  await backend.del(path);
  hide();
  ok('a pending deletion survives leaving the page', writes === 2 && !(path in JSON.parse(saved)));
  await backend.set(path, { revision: 3 });
  runTimers();
  ok('normal timer still saves after a page restore', writes === 3 && JSON.parse(saved)[path]?.revision === 3);
  hide();
  ok('leaving after a normal save does not rewrite storage', writes === 3);
} finally {
  for (const { key, descriptor } of previous) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
}
done();
