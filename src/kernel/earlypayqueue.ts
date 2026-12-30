// The practice lender panel shows the same unpaid and active/settled requests in bounded pages.
import { requestFor, type EarlyPayState } from './earlypay';
import type { Payable } from './payables';

export const EARLYPAY_PAGE_SIZE = 25;
export function earlyPayPage(payables: readonly Payable[], requests: ReadonlyMap<string, EarlyPayState>, limit: number) {
  const eligible = payables.filter((p) => !p.paid || requestFor(requests, p.invoiceId));
  const size = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 0;
  return { rows: eligible.slice(0, size), hasMore: eligible.length > size };
}
