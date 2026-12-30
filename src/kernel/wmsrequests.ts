// Practice customer dispatch requests, isolated from other customers and non-simulated records.
import { requestPickId, requestStatus, type WmsState } from './wms';

export function practiceDispatchRequests(st: WmsState, customerId: string, canSimulate: boolean) {
  if (!canSimulate || !st.customers.get(customerId)?.simulated) return null;
  return [...st.requests.values()].filter((r) => r.customerId === customerId && r.simulated).map((r) => {
    const pick = st.picks.get(requestPickId(r.requestId));
    const validPick = !pick || (pick.customerId === customerId && pick.simulated);
    return { id: r.requestId, orderRef: r.orderRef, wantedAt: r.wantedAt, lines: r.lines, status: validPick ? requestStatus(st, r) : 'needs checking' as const, reason: r.declined?.reason };
  }).sort((a, b) => a.wantedAt - b.wantedAt || a.id.localeCompare(b.id));
}
