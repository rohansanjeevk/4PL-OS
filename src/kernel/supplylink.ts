// Supplier commitment links (#760): the parts the Supabase provider needs on every page, kept apart from
// supplyplan.ts so the first screen does not download the whole supply planner (#1044). supplyplan.ts re-exports
// these, so screens and tests keep importing them from there.
import type { Grain } from './demandfc';

export interface SupplyCommitLinkRow {
  supplier: string;
  cycle: string;
  grain: Grain;
  createdAt: number;
  expiresAt: number;
  revokedAt?: number;
  answers: number;
  lastAnswerAt?: number;
}
export const commitLinkState = (r: SupplyCommitLinkRow, now: number) => (r.revokedAt ? 'revoked' : now > r.expiresAt ? 'expired' : r.answers ? 'answered' : 'open');
/** The supplier's page; the token goes after the #, so it reaches no server log. */
export const commitLinkUrl = (base: string, token: string) => `${base.replace(/\/?$/, '/')}supplier-plan.html#t=${encodeURIComponent(token)}`;
