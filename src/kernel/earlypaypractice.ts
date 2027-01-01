// Read-only early-payment expiry queue for the sandbox's simulated lender offers.
import { projectEarlyPay } from './earlypay';
import type { Payable } from './payables';
import type { KernelEvent } from './types';
import type { Workspace } from './work';

const WINDOW = 24 * 60 * 60 * 1000;
export const PRACTICE_EXPIRY_LIMIT = 5;
type Ev = KernelEvent & { ws?: 'live' };

/** Offers known at `now`, due to expire in the next 24 hours, including both boundaries. */
export function practiceExpiringOffers(payables: readonly Payable[], events: readonly KernelEvent[], now: number, ws: Workspace, canSimulate: boolean) {
  if (ws !== 'sandbox' || !canSimulate || !Number.isFinite(now)) return { total: 0, rows: [] };
  const known = (events as readonly Ev[]).filter((e) => {
    if (e.ws === 'live' || !Number.isFinite(e.recordedAt) || e.recordedAt > now) return false;
    if (e.type === 'EARLYPAY_DECIDED') return true;
    return (e.type === 'EARLYPAY_REQUESTED' || e.type === 'EARLYPAY_OFFERED' || e.type === 'EARLYPAY_REFUSED' || e.type === 'EARLYPAY_STATEMENT') && e.simulated === true;
  });
  const requests = projectEarlyPay(known, now);
  const invoice = new Map(payables.filter((p) => !p.paid && !p.runId).map((p) => [p.invoiceId, p]));
  const matches = [...requests.values()].flatMap((r) => {
    const p = invoice.get(r.invoiceId), o = r.offer;
    if (!p || r.status !== 'offered' || !o || o.simulated !== true || !Number.isFinite(o.expiresAt) || o.expiresAt < now || o.expiresAt - now > WINDOW) return [];
    return [{ requestId: r.requestId, invoiceId: p.invoiceId, number: p.number, expiresAt: o.expiresAt }];
  }).sort((a, b) => a.expiresAt - b.expiresAt || a.invoiceId.localeCompare(b.invoiceId));
  return { total: matches.length, rows: matches.slice(0, PRACTICE_EXPIRY_LIMIT) };
}
