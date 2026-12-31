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

/** Unanswered simulated requests from simulated customers; unavailable outside the sandbox. */
export function practiceUnansweredRequests(st: WmsState, canSimulate: boolean) {
  if (!canSimulate) return [];
  return [...st.requests.values()].filter((r) => r.simulated && st.customers.get(r.customerId)?.simulated && requestStatus(st, r) === 'asked').sort((a, b) => a.wantedAt - b.wantedAt || a.requestId.localeCompare(b.requestId));
}

/** Simulated requests whose expected pick ID belongs to another customer or a non-practice pick.
 * These need review; they are neither an answer nor a basis for writing another pick. */
export function practiceRequestsNeedingChecking(st: WmsState, canSimulate: boolean) {
  if (!canSimulate) return [];
  return [...st.requests.values()].filter((r) => {
    if (!r.simulated || r.declined || !st.customers.get(r.customerId)?.simulated) return false;
    const pick = st.picks.get(requestPickId(r.requestId));
    return !!pick && (!pick.simulated || pick.customerId !== r.customerId);
  }).sort((a, b) => a.wantedAt - b.wantedAt || a.requestId.localeCompare(b.requestId));
}

/** Practice request past its recorded wanted time and still unanswered. Not physical lateness. */
export function practiceRequestPastWanted(st: WmsState, requestId: string, customerId: string, now: number, canSimulate: boolean): boolean {
  if (!canSimulate || !Number.isFinite(now) || !st.customers.get(customerId)?.simulated) return false;
  const request = st.requests.get(requestId);
  return !!request && request.customerId === customerId && request.simulated && Number.isFinite(request.wantedAt) && request.wantedAt > 0 && request.wantedAt < now && requestStatus(st, request) === 'asked';
}
