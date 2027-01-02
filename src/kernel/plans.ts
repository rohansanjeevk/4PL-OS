// Plans for a team (#495): Free, Starter and Growth, with their limits defined once here and read by every screen
// and by the kernel, which refuses the write when a limit is reached. No payments: a paid plan is invoiced by hand.
//
//   where it comes from   the team's live log: the latest TEAM_PLAN_SET (admin-only). A self-serve sign-up writes the
//                         first one, Free with via 'signup', from the database (…_shipper_signup_plans.sql)
//   no plan               no limits, as before: 4PL teams and teams set up by hand keep working unchanged
//   sandbox               plans do not apply in practice: its data is simulated and the simulator alone writes far
//                         more than 25 shipments a month. A plan event is only read from the live workspace
//   shipments             SHIPMENT_CREATED with a creation time in the current calendar month (UTC), counted from the
//                         projected shipments, archived ones included (compaction deletes the event documents)
//   invoice audit import  Free allows one: refused once any carrier invoice from an import (csv, document, typed in,
//                         or a file in the team's EDI inbox read by the scheduled worker) is in the live log. The page
//                         refuses the import (kernel addInvoices); the worker rejects the inbox file with the reason
//                         in edi_files (server/edi/drop.ts). One file, or one import on the page, is one import
//   empty sign-ups        a self-serve team still holding nothing beyond its own setup SIGNUP_PURGE_DAYS after
//                         sign-up is deleted by the scheduled worker (…_signup_purge.sql, purge_empty_signups)
//   people                team members and pending member invitations (client users are not counted); Free has one,
//                         the person who signed up. The database refuses past the limit too
//
// Pure: no React, no storage.
import type { FamilyId } from './eventfamily';

export type PlanId = 'free' | 'starter' | 'growth';
export const PLAN_IDS: PlanId[] = ['free', 'starter', 'growth'];
export const isPlanId = (x: unknown): x is PlanId => x === 'free' || x === 'starter' || x === 'growth';

export interface Plan {
  label: string;
  /** shipments tracked per calendar month (UTC) */
  shipmentsPerMonth: number;
  /** team members, pending invitations included */
  people: number;
  /** invoice audit imports in all; null for no limit */
  auditImports: number | null;
  /** what the plan includes, in plain words */
  includes: string[];
}

export const PLANS: Record<PlanId, Plan> = {
  free: { label: 'Free', shipmentsPerMonth: 25, people: 1, auditImports: 1, includes: ['Tracking for 25 shipments a month', 'One invoice audit import', 'Market rates', 'Marketplace requests'] },
  starter: { label: 'Starter', shipmentsPerMonth: 150, people: 3, auditImports: null, includes: ['Tracking for 150 shipments a month', 'Up to 3 people', 'Invoice audit', 'Market rates', 'Marketplace requests'] },
  growth: { label: 'Growth', shipmentsPerMonth: 1000, people: 10, auditImports: null, includes: ['Tracking for 1,000 shipments a month', 'Up to 10 people', 'Invoice audit', 'Market rates', 'Marketplace requests'] },
};

/** `via: 'signup'` when the database wrote it for a self-serve sign-up; such a team's plan is then changed by the
 *  4PL OS team after an invoice, not by its own admin (the database refuses it). */
export type PlanEvent = { type: 'TEAM_PLAN_SET'; plan: PlanId; previous?: PlanId; via?: 'signup' | 'admin' };

/** Security-pack family of each PlanEvent event (#487). */
export const PLAN_EVENT_FAMILY: Record<PlanEvent['type'], FamilyId> = { TEAM_PLAN_SET: 'people' };

export interface PlanState {
  plan: PlanId;
  by: string;
  at: number;
  /** the team started by self-serve sign-up */
  selfServe: boolean;
}

type Ev = { type: string; ws?: string; recordedAt?: number; actor?: string };
/** The plan in force: the latest valid TEAM_PLAN_SET in the live log, or null when none (no limits). */
export function projectPlan(events: Iterable<Ev>): PlanState | null {
  let out: PlanState | null = null;
  let selfServe = false;
  for (const e of events) {
    if (e.type !== 'TEAM_PLAN_SET' || e.ws !== 'live') continue;
    const p = e as Ev & Partial<PlanEvent>;
    if (!isPlanId(p.plan)) continue;
    if (p.via === 'signup') selfServe = true;
    const at = p.recordedAt ?? 0;
    if (!out || at >= out.at) out = { plan: p.plan, by: p.actor ?? 'system', at, selfServe: false };
  }
  return out ? { ...out, selfServe } : null;
}

/** The first moment of the calendar month (UTC) holding `now`. */
export const monthStart = (now: number) => {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
};

export interface PlanUsage {
  shipmentsThisMonth: number;
  auditImports: number;
}
const IMPORT_SOURCES = new Set(['csv', 'document', 'edi', 'manual']);
/** What a team has used against its plan. `ships` are the live shipments, archived ones included. */
export function planUsage(events: Iterable<Ev & { source?: string }>, ships: Iterable<{ createdAt: number; plan?: { sim?: unknown } }>, now: number): PlanUsage {
  const from = monthStart(now);
  let shipmentsThisMonth = 0;
  for (const s of ships) if (s.createdAt >= from && s.createdAt <= now && !s.plan?.sim) shipmentsThisMonth++;
  let auditImports = 0;
  for (const e of events) if (e.type === 'INVOICE_RECEIVED' && e.ws === 'live' && IMPORT_SOURCES.has(e.source ?? '')) auditImports = 1;
  return { shipmentsThisMonth, auditImports };
}

/** Days after sign-up when a self-serve team that holds nothing beyond its own setup is deleted (the purge in
 *  …_signup_purge.sql uses the same number; a test holds them together). */
export const SIGNUP_PURGE_DAYS = 30;

export type PlanAction = 'shipment' | 'auditImport' | 'person';
const n = (x: number) => x.toLocaleString('en-IN');
const upgrade = (plan: PlanId, selfServe: boolean) =>
  plan === 'growth' ? 'Write to the 4PL OS team for a larger plan.' : selfServe ? 'Write to the 4PL OS team to move to a larger plan.' : 'An admin can move the team to a larger plan under Sim & data → Plan.';

/**
 * Why this action is refused under the plan, in plain words, or null when it fits. `people` is the count of team
 * members and pending member invitations now; `adding` how many shipments the action creates.
 */
export function planRefusal(state: PlanState | null, usage: PlanUsage, action: PlanAction, o: { people?: number; adding?: number } = {}): string | null {
  if (!state) return null;
  const p = PLANS[state.plan];
  const more = upgrade(state.plan, state.selfServe);
  if (action === 'shipment') {
    const adding = o.adding ?? 1;
    if (usage.shipmentsThisMonth + adding <= p.shipmentsPerMonth) return null;
    return `The ${p.label} plan tracks ${n(p.shipmentsPerMonth)} shipments a month, and ${n(usage.shipmentsThisMonth)} are used this month. ${more}`;
  }
  if (action === 'auditImport') {
    if (p.auditImports == null || usage.auditImports < p.auditImports) return null;
    return `The ${p.label} plan includes ${p.auditImports === 1 ? 'one invoice audit import' : `${p.auditImports} invoice audit imports`}, and it is used. ${more}`;
  }
  const people = o.people ?? 0;
  if (people < p.people) return null;
  return `The ${p.label} plan has room for ${p.people === 1 ? 'one person' : `${p.people} people`}, and the team has ${n(people)} with invitations. ${more}`;
}

/** The event an admin writes to move the team to `plan`; refused for a self-serve team or an unknown plan. */
export function planEvent(state: PlanState | null, plan: PlanId): PlanEvent {
  if (!isPlanId(plan)) throw new Error('Choose Free, Starter or Growth.');
  if (state?.selfServe) throw new Error('This team signed up on its own: the 4PL OS team moves it to another plan after an invoice.');
  if (state?.plan === plan) throw new Error(`The team is already on the ${PLANS[plan].label} plan.`);
  return { type: 'TEAM_PLAN_SET', plan, ...(state ? { previous: state.plan } : {}), via: 'admin' };
}
