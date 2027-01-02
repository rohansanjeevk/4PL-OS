// Light seam for client contracts (#2123): the kernel reads the contract in force per
// client, and feeds its targets and penalty clause into the SLA budget and cost of
// lateness, on every screen, so those pieces live here and the penalty, credit,
// renewal and review wording in clientcontract.ts arrives with its screens.
// clientcontract.ts re-exports everything here, so its screens and tests are unchanged.
import type { Mode } from './types';
import { MergedMap, contractsInForce, mergedIds } from './mergedids';
import { cleanClocks, type ClockTerms } from './sla';
import type { LatenessSettings } from './lateness';
import type { ChargeCode } from './audit';
import { PASS_CODES } from './surcharges';
import type { FamilyId } from './eventfamily';

export const MODES: Mode[] = ['ocean', 'air', 'road', 'warehouse'];
export const MODE_WORD: Record<Mode, string> = { ocean: 'ocean', air: 'air', road: 'road', warehouse: 'warehouse' };

export interface ClientTerms extends ClockTerms {
  ref?: string; // the contract's own number
  startAt?: number;
  renewalAt?: number; // the day the contract ends unless renewed
  noticeDays?: number; // notice needed before that day
  paymentDays?: number;
  /** credit limit in rupees, set by a person only (#2332): never read from a contract by
   *  the reader and never derived; absent means no limit is on record and exposure is
   *  not checked against one. Internal only, never shown to the client */
  creditLimitInr?: number;
  onTimeTarget?: number; // 0.5 to 1
  late?: Partial<Record<Mode, number>>; // hours past plan before a delivery counts as late
  podH?: number;
  penalty?: { perDay?: number; perLate?: number; cap?: number }; // INR
  /** carrier charges billed on to the client at what the carrier billed (#387): fuel, detention, extras */
  passThrough?: ChargeCode[];
  /** false: the client opted out of shared loads with other clients (#420); absent or true: it may be pooled */
  sharedLoads?: boolean;
}
/** `evidence` ties a term (keyed as in TERM_KEYS) to the passage of the contract it was read from. */
export type ClientContractEvent = { type: 'CLIENT_CONTRACT_SET'; clientId: string; terms: ClientTerms | null; evidence?: Record<string, string> };

/** Security-pack family of each ClientContractEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const CLIENT_CONTRACT_EVENT_FAMILY: Record<ClientContractEvent['type'], FamilyId> = {
  CLIENT_CONTRACT_SET: 'terms',
};

export interface ContractState {
  clientId: string;
  terms: ClientTerms;
  evidence: Record<string, string>;
  by: string;
  at: number;
  /** every client it holds for, when a merge made that more than one (#744) */
  covers?: string[];
}
export const CLOCK_KEYS = ['ackH.critical', 'ackH.high', 'ackH.medium', 'ackH.low', 'resolveH.critical', 'resolveH.high', 'resolveH.medium', 'resolveH.low'] as const;
export function clockParts(key: string) {
  if (!(CLOCK_KEYS as readonly string[]).includes(key)) return;
  return key.split('.') as ['ackH' | 'resolveH', import('./types').Severity];
}
export const TERM_KEYS = ['ref', 'startAt', 'renewalAt', 'noticeDays', 'paymentDays', 'onTimeTarget', 'late.ocean', 'late.air', 'late.road', 'late.warehouse', 'podH', ...CLOCK_KEYS, 'penalty.perLate', 'penalty.perDay', 'penalty.cap'] as const;
export type TermKey = (typeof TERM_KEYS)[number];

const num = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
/** Only values that make sense are kept; anything else in a contract is dropped, never corrected. */
export function cleanTerms(t: ClientTerms): ClientTerms {
  const out: ClientTerms = cleanClocks(t);
  if (typeof t.ref === 'string' && t.ref.trim()) out.ref = t.ref.trim().slice(0, 60);
  if (num(t.startAt, 0, 4e12)) out.startAt = t.startAt;
  if (num(t.renewalAt, 0, 4e12)) out.renewalAt = t.renewalAt;
  if (num(t.noticeDays, 0, 730)) out.noticeDays = Math.round(t.noticeDays!);
  if (num(t.paymentDays, 0, 365)) out.paymentDays = Math.round(t.paymentDays!);
  if (num(t.creditLimitInr, 0.01, 1e12)) out.creditLimitInr = Math.round(t.creditLimitInr! * 100) / 100;
  if (num(t.onTimeTarget, 0.5, 1)) out.onTimeTarget = t.onTimeTarget;
  const late: Partial<Record<Mode, number>> = {};
  for (const m of MODES) if (num(t.late?.[m], 0.01, 24 * 90)) late[m] = t.late![m];
  if (Object.keys(late).length) out.late = late;
  if (num(t.podH, 0.01, 24 * 90)) out.podH = t.podH;
  const p: NonNullable<ClientTerms['penalty']> = {};
  for (const k of ['perDay', 'perLate', 'cap'] as const) if (num(t.penalty?.[k], 0.01, 1e9)) p[k] = t.penalty![k];
  if (p.perDay || p.perLate) out.penalty = p; // a cap alone is not a penalty
  const pass = PASS_CODES.filter((c) => Array.isArray(t.passThrough) && t.passThrough.includes(c));
  if (pass.length) out.passThrough = pass;
  if (typeof t.sharedLoads === 'boolean') out.sharedLoads = t.sharedLoads;
  return out;
}
/** The contract in force per client. After a merge there is one, listed under the client that stayed, and a lookup by
 *  the merged client's id answers with it (#744). */
export function projectContracts(events: { type: string; recordedAt: number; actor: string }[]): Map<string, ContractState> {
  const ids = mergedIds(events);
  const m: [string, ContractState][] = contractsInForce<ClientTerms>(events, ids).map((c) => {
    const evidence: Record<string, string> = {};
    for (const k of TERM_KEYS) if (typeof c.evidence?.[k] === 'string' && c.evidence[k].trim()) evidence[k] = c.evidence[k].trim().slice(0, 400);
    return [c.clientId, { clientId: c.clientId, terms: cleanTerms(c.terms), evidence, by: c.by, at: c.at, ...(c.covers.length > 1 ? { covers: c.covers } : {}) }];
  });
  return new MergedMap(m, ids.contract);
}
/** Every client a contract holds for: its own, and those merged into it. */
export const coveredBy = (c: Pick<ContractState, 'clientId' | 'covers'>) => c.covers ?? [c.clientId];

// ---------- feeding the screens that already hold these figures ----------
/** On-time targets with each contract's target, unless the target was changed on the SLA budget screen after the contract was saved. */
export function withContractTargets(set: Map<string, { onTime: number; by: string; at: number }>, contracts: Map<string, ContractState>) {
  const out = new Map(set);
  for (const c of contracts.values()) {
    for (const id of coveredBy(c)) {
      const cur = out.get(id);
      if (c.terms.onTimeTarget != null && (!cur || cur.at < c.at)) out.set(id, { onTime: c.terms.onTimeTarget, by: c.by, at: c.at });
    }
  }
  return out;
}
/** Cost-of-lateness settings with each contract's penalty clause, unless the client's penalty was changed there after the contract was saved. */
export function withContractPenalties(st: LatenessSettings, contracts: Map<string, ContractState>): LatenessSettings {
  const clients = new Map(st.clients);
  for (const c of contracts.values()) {
    for (const id of coveredBy(c)) {
      const cur = clients.get(id);
      if (c.terms.penalty && (!cur || cur.at < c.at)) clients.set(id, { ...c.terms.penalty, note: `client contract${c.terms.ref ? ` ${c.terms.ref}` : ''}`, by: c.by, at: c.at });
    }
  }
  return { clients, sites: st.sites };
}
