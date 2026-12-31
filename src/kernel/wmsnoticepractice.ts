// Uncheckable expected times on one customer's simulated warehouse notices; no lateness inference.
import type { WmsState } from './wms';

export function practiceNoticesWithoutExpectedTime(st: WmsState, customerId: string, canSimulate: boolean): { id: string; ref: string }[] | null {
  if (!canSimulate || !st.customers.get(customerId)?.simulated) return null;
  return [...st.asns.values()]
    .filter((n) => n.customerId === customerId && n.simulated && n.status === 'expected' && !n.received && (!Number.isFinite(n.expectedAt) || n.expectedAt <= 0 || n.expectedAt > 8.64e15))
    .map((n) => ({ id: n.asnId, ref: n.ref }))
    .sort((a, b) => a.ref.localeCompare(b.ref) || a.id.localeCompare(b.id));
}
