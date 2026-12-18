// Background work (#311). Heavy, pure functions (tasks.ts) run in a small pool of module workers, so the screen
// stays responsive and independent runs go in parallel. Where workers are not available (tests, an old browser,
// a worker that fails to start) the same function runs on the main thread after a short yield, so the answer is
// the same either way; only the waiting differs.
import { TASKS, type TaskArgs, type TaskName, type TaskResult } from './work/tasks';

interface Job {
  id: number;
  name: TaskName;
  args: unknown[];
  ok: (v: unknown) => void;
  fail: (e: Error) => void;
}
const SIZE = Math.max(1, Math.min(4, (typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 2) - 1));
const idle: Worker[] = [];
const all: Worker[] = [];
const queue: Job[] = [];
const running = new Map<number, Job>();
const busy = new Map<Worker, number>();
let seq = 0;
let broken = typeof Worker === 'undefined';

function spawn(): Worker | null {
  if (broken || all.length >= SIZE) return null;
  try {
    const w = new Worker(new URL('./work/worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>) => {
      const job = running.get(e.data.id);
      running.delete(e.data.id);
      busy.delete(w);
      idle.push(w);
      if (job) e.data.ok ? job.ok(e.data.result) : job.fail(new Error(e.data.error));
      pump();
    };
    w.onerror = (e) => {
      // a worker that cannot start or crashes: give up on workers and finish its job here
      e.preventDefault?.();
      const id = busy.get(w);
      broken = true;
      for (const x of all) x.terminate();
      all.length = idle.length = 0;
      busy.clear();
      const left = [...(id != null && running.has(id) ? [running.get(id)!] : []), ...running.values()];
      running.clear();
      for (const j of new Set(left)) here(j);
      while (queue.length) here(queue.shift()!);
    };
    all.push(w);
    return w;
  } catch {
    broken = true;
    return null;
  }
}
function here(job: Job) {
  setTimeout(async () => {
    try {
      job.ok(await (TASKS[job.name] as (...a: unknown[]) => unknown)(...job.args));
    } catch (err) {
      job.fail(err instanceof Error ? err : new Error(String(err)));
    }
  }, 0);
}
function pump(): void {
  while (queue.length) {
    if (broken) {
      here(queue.shift()!);
      continue;
    }
    const w = idle.pop() ?? spawn();
    if (!w) return;
    const job = queue.shift()!;
    running.set(job.id, job);
    busy.set(w, job.id);
    w.postMessage({ id: job.id, name: job.name, args: job.args });
  }
}
/** Runs a task from tasks.ts in a background worker (or here, when there are none); resolves to its result. */
export function runTask<N extends TaskName>(name: N, ...args: TaskArgs<N>): Promise<TaskResult<N>> {
  return new Promise((ok, fail) => {
    queue.push({ id: ++seq, name, args, ok: ok as (v: unknown) => void, fail });
    pump();
  });
}
/** How many tasks can run at once. */
export const parallel = () => (broken ? 1 : SIZE);
/** Workers off: every task runs on the main thread (tests compare the two). */
export function workersOff() {
  broken = true;
}
