// The kernel's projection pool (#675 slice 4): exceptions, freight audit and scorecards run in module
// workers once the fleet is large enough for them to cost a click. Separate from workers.ts (#311) so
// the kernel does not pull the twin/optimiser tasks into the main bundle, and vice versa. Where there
// is no Worker (tests, a failed worker) `projectionWorkersAvailable` is false and the kernel computes
// synchronously, exactly as before.
import { PROJECTION_TASKS, type ProjectionTaskArgs, type ProjectionTaskName, type ProjectionTaskResult } from './work/projectiontasks';
import { createPool } from './work/pool';

const pool = createPool(() => new Worker(new URL('./work/projectionworker.ts', import.meta.url), { type: 'module' }), PROJECTION_TASKS);

export function runProjectionTask<N extends ProjectionTaskName>(name: N, ...args: ProjectionTaskArgs<N>): Promise<ProjectionTaskResult<N>> {
  return pool.runTask(name, ...args) as Promise<ProjectionTaskResult<N>>;
}
export const projectionWorkersAvailable = () => pool.available();
