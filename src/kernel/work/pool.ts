// A small pool of module workers for pure tasks (#311, generalised for #675 slice 4). Where workers are
// not available (tests, an old browser, a worker that fails to start) the same function runs on the main
// thread after a short yield, so the answer is the same either way; only the waiting differs. Each pool
// has its own worker entry, so importing one pool does not pull another pool's tasks into the bundle.
export interface TaskPool<T extends Record<string, (...args: never[]) => unknown>> {
  runTask<N extends keyof T>(name: N, ...args: Parameters<T[N]>): Promise<Awaited<ReturnType<T[N]>>>;
  /** runs a task that reports as it goes: it is given a function after its arguments, and what it passes on reaches `onStep`.
   *  `stop()` ends it at once (its worker is ended, so nothing it was doing goes on) and the promise fails with STOPPED */
  watchTask<N extends keyof T>(name: N, args: unknown[], onStep: (v: unknown) => void): { done: Promise<Awaited<ReturnType<T[N]>>>; stop: () => void };
  parallel(): number;
  /** false where there is no Worker (tests, artifact fallback) or after a worker failed */
  available(): boolean;
  /** workers off: every task runs on the main thread (tests compare the two) */
  workersOff(): void;
}

/** How a watched task fails when it is stopped. */
export const STOPPED = 'stopped';

interface Job {
  onStep?: (v: unknown) => void;
  stopped?: boolean;
  id: number;
  name: string;
  args: unknown[];
  ok: (v: unknown) => void;
  fail: (e: Error) => void;
}

export function createPool<T extends Record<string, (...args: never[]) => unknown>>(makeWorker: () => Worker, tasks: T): TaskPool<T> {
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
      const w = makeWorker();
      w.onmessage = (e: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string; step?: unknown }>) => {
        const job = running.get(e.data.id);
        if ('step' in e.data) {
          job?.onStep?.(e.data.step);
          return;
        }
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
        // here a report is also a pause, so that the page can draw it and a press of Stop is heard
        const step = async (v: unknown) => {
          if (!job.stopped) job.onStep!(v);
          await new Promise((r) => setTimeout(r, 0));
          if (job.stopped) throw new Error(STOPPED);
        };
        job.ok(await (tasks[job.name] as (...a: unknown[]) => unknown)(...job.args, ...(job.onStep ? [step] : [])));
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
      w.postMessage({ id: job.id, name: job.name, args: job.args, ...(job.onStep ? { watch: true } : {}) });
    }
  }
  function stop(job: Job) {
    if (job.stopped) return;
    job.stopped = true;
    const q = queue.indexOf(job);
    if (q >= 0) queue.splice(q, 1);
    for (const [w, id] of busy) if (id === job.id) {
      w.terminate();
      busy.delete(w);
      running.delete(id);
      all.splice(all.indexOf(w), 1);
    }
    job.fail(new Error(STOPPED));
    pump();
  }
  return {
    runTask: (name, ...args) =>
      new Promise((ok, fail) => {
        queue.push({ id: ++seq, name: name as string, args, ok: ok as (v: unknown) => void, fail });
        pump();
      }),
    watchTask: (name, args, onStep) => {
      let job!: Job;
      const done = new Promise<never>((ok, fail) => {
        job = { id: ++seq, name: name as string, args, ok: ok as (v: unknown) => void, fail, onStep };
        queue.push(job);
        pump();
      });
      return { done, stop: () => stop(job) };
    },
    parallel: () => (broken ? 1 : SIZE),
    available: () => !broken,
    workersOff: () => {
      broken = true;
    },
  };
}
