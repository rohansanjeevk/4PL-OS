// Shared recorded order ID values in a sandbox robot replay. This does not infer a handoff.
import type { Recording } from './robotreplay';
import type { Workspace } from './work';

export const SHARED_ROBOT_ORDER_LIMIT = 10;

/** Distinct nonblank order ID values reported by more than one robot in this recording. */
export function sharedRobotOrders(ws: Workspace, rec: Recording) {
  if (ws !== 'sandbox') throw new Error('Recorded robot orders are available in the sandbox only.');
  const robotsByOrder = new Map<string, Set<string>>();
  for (const m of rec.messages) {
    const id = m.state.orderId?.trim();
    if (!id) continue;
    const robots = robotsByOrder.get(id) ?? new Set<string>();
    robots.add(m.vehicle);
    robotsByOrder.set(id, robots);
  }
  const shared = [...robotsByOrder].filter(([, robots]) => robots.size > 1)
    .map(([id, robots]) => ({ id, robots: [...robots].sort() }))
    .sort((a, b) => a.id.localeCompare(b.id));
  return { total: shared.length, rows: shared.slice(0, SHARED_ROBOT_ORDER_LIMIT) };
}
