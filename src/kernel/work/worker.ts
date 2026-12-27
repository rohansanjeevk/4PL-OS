// The background worker (#311): runs one task from tasks.ts per message and posts the result back.
import { TASKS, type TaskName } from './tasks';

self.onmessage = async (e: MessageEvent<{ id: number; name: TaskName; args: unknown[]; watch?: boolean }>) => {
  const { id, name, args, watch } = e.data;
  // a watched task reports as it goes
  const step = (v: unknown) => (self as unknown as Worker).postMessage({ id, step: v });
  try {
    const result = await (TASKS[name] as (...a: unknown[]) => unknown)(...args, ...(watch ? [step] : []));
    (self as unknown as Worker).postMessage({ id, ok: true, result });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
