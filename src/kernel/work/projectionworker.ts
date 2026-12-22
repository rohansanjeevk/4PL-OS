// The projection worker (#675 slice 4): runs one task from projectiontasks.ts per message.
import { PROJECTION_TASKS, type ProjectionTaskName } from './projectiontasks';

self.onmessage = async (e: MessageEvent<{ id: number; name: ProjectionTaskName; args: unknown[] }>) => {
  const { id, name, args } = e.data;
  try {
    const result = await (PROJECTION_TASKS[name] as (...a: unknown[]) => unknown)(...args);
    (self as unknown as Worker).postMessage({ id, ok: true, result });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
