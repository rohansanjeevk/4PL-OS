// The practice lender panel shows the same unpaid and active/settled requests in bounded pages.
import { requestFor, type EarlyPayState } from './earlypay';
import type { Payable } from './payables';

export const EARLYPAY_PAGE_SIZE = 25;

/** The invoices the panel lists: unpaid, plus paid ones an active or settled request still holds. */
export function earlyPayRows(payables: readonly Payable[], requests: ReadonlyMap<string, EarlyPayState>): Payable[] {
  return payables.filter((p) => !p.paid || requestFor(requests, p.invoiceId));
}

export function earlyPayPage(payables: readonly Payable[], requests: ReadonlyMap<string, EarlyPayState>, limit: number) {
  const eligible = earlyPayRows(payables, requests);
  const size = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 0;
  return { rows: eligible.slice(0, size), hasMore: eligible.length > size };
}

/** The queues the Early payment list can be filtered to (#1850). “Waiting”, “accepted” and “finished” use the
 *  same meanings as the early-payment summary; “expiring” is the practice expiry list’s queue: a simulated offer
 *  still standing on an unpaid invoice outside a payment run, expiring within 24 hours, boundaries included. */
export type EarlyPayQueue = 'all' | 'waiting' | 'expiringSoon' | 'accepted' | 'finished';
export function filterEarlyPay(payables: readonly Payable[], requests: ReadonlyMap<string, EarlyPayState>, queue: EarlyPayQueue, now: number): Payable[] {
  if (queue === 'all') return [...payables];
  const stateFor = (p: Payable) => requestFor(requests, p.invoiceId) ?? [...requests.values()].reverse().find((r) => r.invoiceId === p.invoiceId);
  return payables.filter((p) => {
    const r = stateFor(p);
    if (!r) return false;
    if (queue === 'waiting') return r.status === 'offered';
    if (queue === 'accepted') return r.status === 'accepted';
    if (queue === 'finished') return ['refused', 'expired', 'declined', 'settled'].includes(r.status);
    return r.status === 'offered' && !p.paid && !p.runId && !!r.offer && Number.isFinite(now) && Number.isFinite(r.offer.expiresAt) && r.offer.expiresAt >= now && r.offer.expiresAt - now <= 24 * 3600_000;
  });
}
