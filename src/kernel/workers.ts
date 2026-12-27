// Background work (#311). Heavy, pure functions (work/tasks.ts) run in a small pool of module workers,
// so the screen stays responsive and independent runs go in parallel. The pool itself is work/pool.ts;
// the kernel's projection pool (#675 slice 4) is separate, so neither pulls the other's tasks in.
import { TASKS, type TaskArgs, type TaskName, type TaskResult } from './work/tasks';
import { createPool } from './work/pool';

const pool = createPool(() => new Worker(new URL('./work/worker.ts', import.meta.url), { type: 'module' }), TASKS);

/** Runs a task from tasks.ts in a background worker (or here, when there are none); resolves to its result. */
export function runTask<N extends TaskName>(name: N, ...args: TaskArgs<N>): Promise<TaskResult<N>> {
  return pool.runTask(name, ...args) as Promise<TaskResult<N>>;
}
/** Runs a task that reports as it goes, and can be stopped (`STOPPED`). */
export const watchTask = <N extends TaskName>(name: N, args: unknown[], onStep: (v: unknown) => void) => pool.watchTask(name, args, onStep) as { done: Promise<TaskResult<N>>; stop: () => void };
/** How many tasks can run at once. */
export const parallel = () => pool.parallel();
/** Workers off: every task runs on the main thread (tests compare the two). */
export const workersOff = () => pool.workersOff();
