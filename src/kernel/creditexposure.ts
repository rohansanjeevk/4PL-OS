// Client credit exposure (#2332): what each client owes and is about to owe, against a
// credit limit a person set in the client's contract terms, so a person can see who is
// over or near their limit before more work is taken on. Internal only: exposure, limits
// and headroom never reach a client view or the portal.
//
//   limit       only a limit a person set (`creditLimitInr` in the contract terms) is
//               checked against. It is never read from a contract by the reader, never
//               derived from payment days, past invoices or anything else, and a client
//               with no limit on record is listed as not checked: no flag beside them
//               does not show they are within any limit
//   owed        outstanding approved receivables, as payables.ts already works them out
//               (approved total less approved credit notes and receipts recorded), with
//               the overdue part named apart
//   about to    draft client invoices and delivered-not-yet-billed priced work, each
//   owe         shown apart and added into the total only as its own named part
//   state       over the limit, near it (four fifths or more used), within it, or not
//               checked. Headroom is the limit less the total, negative when over
//
// Advice only: nothing is held, blocked, booked, billed or contacted from here, and
// whether to take more work from a client over their limit is a person's decision.
// Recorded amounts only, in rupees; practice figures in the sandbox are simulated.
import type { ClientInvoiceState } from './billing';
import type { ContractState } from './contractseam';
import type { Receivable } from './payables';

/** The share of a limit at which a client counts as near it. */
export const NEAR_SHARE = 0.8;

export type CreditState = 'over' | 'near' | 'within' | 'not checked';

export interface CreditExposure {
  clientId: string;
  /** the limit a person set, or null when none is on record (never guessed) */
  limitInr: number | null;
  /** outstanding on approved invoices, less receipts and approved credit notes */
  owedInr: number;
  /** the part of what is owed that is past its due date */
  overdueInr: number;
  /** draft client invoices not yet approved */
  draftInr: number;
  /** delivered, priced and not yet billed */
  unbilledInr: number;
  /** owed + draft + unbilled, each part named above */
  totalInr: number;
  /** limit less total; null when no limit is on record */
  headroomInr: number | null;
  /** total as a share of the limit; null when no limit is on record */
  usedShare: number | null;
  state: CreditState;
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Exposure per client from the recorded projections. `unbilledByClient` is the priced
 * delivered-not-yet-billed amount per client, worked out by the caller from the billing
 * rows; a client absent from it has none counted, never an estimate. Clients with a
 * limit on record are listed even at zero, so a set limit is visible; clients with
 * neither a limit nor anything owed or about to be owed are left out.
 */
export function creditExposure(
  receivables: readonly Receivable[],
  clientInvoices: readonly ClientInvoiceState[],
  contracts: ReadonlyMap<string, ContractState>,
  unbilledByClient: ReadonlyMap<string, number>,
  now: number,
): CreditExposure[] {
  const rows = new Map<string, CreditExposure>();
  const row = (clientId: string) => {
    let x = rows.get(clientId);
    if (!x) {
      const limit = contracts.get(clientId)?.terms.creditLimitInr;
      x = {
        clientId,
        limitInr: typeof limit === 'number' && limit > 0 ? limit : null,
        owedInr: 0,
        overdueInr: 0,
        draftInr: 0,
        unbilledInr: 0,
        totalInr: 0,
        headroomInr: null,
        usedShare: null,
        state: 'not checked',
      };
      rows.set(clientId, x);
    }
    return x;
  };
  for (const c of contracts.values()) if (c.terms.creditLimitInr != null) row(c.clientId);
  for (const r of receivables) {
    if (!(r.outstandingInr > 0)) continue;
    const x = row(r.clientId);
    x.owedInr = r2(x.owedInr + r.outstandingInr);
    if (r.dueAt < now) x.overdueInr = r2(x.overdueInr + r.outstandingInr);
  }
  for (const i of clientInvoices) {
    if (i.status !== 'draft') continue;
    const credits = i.credits.filter((c) => c.status === 'approved').reduce((a, c) => a + c.totalInr, 0);
    const amount = Math.max(0, r2(i.totalInr - credits));
    if (amount > 0) row(i.clientId).draftInr = r2(row(i.clientId).draftInr + amount);
  }
  for (const [clientId, amount] of unbilledByClient) {
    if (amount > 0) row(clientId).unbilledInr = r2(row(clientId).unbilledInr + amount);
  }
  const out = [...rows.values()].filter((x) => x.limitInr != null || x.owedInr > 0 || x.draftInr > 0 || x.unbilledInr > 0);
  for (const x of out) {
    x.totalInr = r2(x.owedInr + x.draftInr + x.unbilledInr);
    if (x.limitInr != null) {
      x.headroomInr = r2(x.limitInr - x.totalInr);
      x.usedShare = x.totalInr / x.limitInr;
      x.state = x.totalInr > x.limitInr ? 'over' : x.usedShare >= NEAR_SHARE ? 'near' : 'within';
    }
  }
  const rank: Record<CreditState, number> = { over: 0, near: 1, within: 2, 'not checked': 3 };
  return out.sort((a, b) => rank[a.state] - rank[b.state] || b.totalInr - a.totalInr || a.clientId.localeCompare(b.clientId));
}
