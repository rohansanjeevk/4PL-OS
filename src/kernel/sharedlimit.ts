// One limit for 24 hours that every agent acting alone shares (#1459). It sits on top of each one's own limits and replaces none.
//
//   counts    what the three gates count, by their own functions: everyday jobs (agents/book.ts), carrier bookings with the autopilot's
//             tenders (bookingagent.ts), and the ops room's moves (ops.ts). What costs nothing is not held back
//   unset     zero, so nothing that spends goes ahead alone until an admin sets it, whatever the other limits say
//   asked     by each gate, so that a step that would pass it waits with the reason
//   the check `guardShared` runs inside the kernel's `put` on every write, after the gates and with nothing awaited before what is
//             written is held. It counts a document's steps together, and what was written here and is not back in the log
//
// Two people's pages that write in the same moment, before either sees the other's, are beyond a check on the page: that needs the
// database. So the live workspace has a shared limit only where the store checks it itself: the team database (migrations
// `20261227130000` and `20270101090000`, #1464). The Claude artifact's shared store has no such rule, so there nothing in the live
// workspace spends alone.
import type { KernelEvent, ShipmentState } from './types';
import { numberFormat } from './intl';
import type { FamilyId } from './eventfamily';
import { D } from './ids';
import { spentAlone as roomSpent } from './ops';
import { projectBookings, spentAlone as deskSpent } from './bookingagent';
import { projectOrders } from './orders';
import { isDesk } from './agents/contract';
import { DUTIES, EXISTING, SPENDS } from './agents/registry';

/** Admin only (roles.ts). */
export type SharedLimitEvent = { type: 'AGENT_SHARED_LIMIT_SET'; perDayInr: number };
export const SHARED_LIMIT_EVENT_FAMILY: Record<SharedLimitEvent['type'], FamilyId> = { AGENT_SHARED_LIMIT_SET: 'automation' };
/** On since the database makes the event an admin's and refuses a live step past the limit (#1464). */
export const SHARED_ON_LIVE = true;
/** Whether the limit can be set, and lets anything through, in this workspace: always in the sandbox; in the live workspace only
 *  where the store checks it itself (`Backend.guardsSharedLimit`). */
export const sharedOn = (workspace: 'live' | 'sandbox', guarded: boolean): boolean => workspace !== 'live' || (SHARED_ON_LIVE && guarded);

type Log = readonly KernelEvent[];
const amount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const inr = (v: number) => `₹${numberFormat('en-IN', { maximumFractionDigits: 2 }).format(v)}`;

export interface SharedLimit {
  /** zero: nothing that spends goes ahead alone */
  perDayInr: number;
  by?: string;
  at?: number;
}
/** Every setting by a person, oldest first. */
export const sharedChanges = (events: Log): Required<SharedLimit>[] =>
  events.flatMap((e) => (e.type === 'AGENT_SHARED_LIMIT_SET' && e.actor !== 'system' && !isDesk(e.actor) && amount(e.perDayInr) ? [{ perDayInr: e.perDayInr, by: e.actor, at: e.recordedAt }] : []));
export const sharedLimit = (events: Log): SharedLimit => sharedChanges(events).at(-1) ?? { perDayInr: 0 };

export interface SharedPart {
  id: string;
  name: string;
  inr: number;
}
const NO_SHIPS = new Map<string, ShipmentState>();
const recent = (e: KernelEvent, t: number) => e.recordedAt > t - D;
/** What each agent spent with nobody approving in the 24 hours before `t`; those that spent nothing are left out. `desk` is the
 *  bookings' own figure where the caller has it already. */
export function sharedParts(events: Log, t: number, desk?: number): SharedPart[] {
  const jobs = new Map<string, number>();
  // read from the records themselves: every waiting proposal asks this, and working out the agents' whole book each time was most of a
  // practice year's running time. A job done alone counts once, however often it is written
  const seen = new Set<string>();
  for (const e of events)
    if (e.type === 'AGENT_DONE' && e.alone && recent(e, t) && !seen.has(e.proposalId)) {
      seen.add(e.proposalId);
      jobs.set(e.duty, (jobs.get(e.duty) ?? 0) + (e.moneyInr ?? 0));
    }
  const all = events as KernelEvent[];
  const booked = desk ?? (events.some((e) => recent(e, t) && ((e.type === 'AGENT_BOOKING_MADE' && e.alone) || (e.type === 'TENDER_SENT' && e.actor === 'system'))) ? deskSpent(projectBookings(all), { events: all, loads: projectOrders(all, NO_SHIPS, t).loads, shipments: NO_SHIPS, now: t }) : 0);
  return [
    ...[...jobs].map(([id, v]) => ({ id, name: (DUTIES as Record<string, { name: string }>)[id]?.name ?? 'A taught routine', inr: v })),
    { id: 'carrier.booking', name: EXISTING['carrier.booking'].name, inr: booked },
    { id: 'lead.room', name: EXISTING['lead.room'].name, inr: roomSpent(events, t) },
  ].filter((p) => p.inr > 0);
}
export const sharedSpent = (events: Log, t: number, desk?: number): number => sharedParts(events, t, desk).reduce((a, p) => a + p.inr, 0);
/** What all of them may still spend alone at `t`. */
export const sharedLeft = (events: Log, t: number): number => {
  const { perDayInr } = sharedLimit(events);
  return perDayInr > 0 ? Math.max(0, perDayInr - sharedSpent(events, t)) : 0;
};
/** Why a step that costs this may not go ahead alone under the shared limit; empty when it may. */
export function sharedWaits(costInr: number, events: Log, t: number, desk?: number): string[] {
  if (costInr === 0) return [];
  const { perDayInr } = sharedLimit(events);
  if (!(perDayInr > 0)) return ['No limit shared by all agents is set, so a person decides whatever spends money.'];
  const spent = sharedSpent(events, t, desk);
  return spent + costInr <= perDayInr ? [] : [overShared(perDayInr, spent)];
}
const overShared = (most: number, spent: number) => `Agents have spent ${Number.isFinite(spent) ? inr(spent) : 'an unknown amount'} alone in the last 24 hours. With this they would pass the ${inr(most)} they may spend together.`;

/** A record of money spent, or decided on, with no person behind it. The database's `alone_step` (migration
 *  `20270101090000_shared_limit_check.sql`) names the same steps: keep the two in step. */
export const alone = (e: KernelEvent) =>
  (SPENDS.has(e.type) && (e.actor === 'system' || isDesk(e.actor))) || ((e.type === 'AGENT_DONE' || e.type === 'AGENT_BOOKING_MADE') && e.alone) || (e.type === 'OPS_ACTED_ALONE' && e.approved.length > 0) || (e.type === 'OPS_PLAN_DECIDED' && e.auto && e.approved.length > 0);
/** The kernel's last check on a document, whoever wrote it. `log` holds everything written here and not back yet.
 *  Returns what the document adds to what agents spent alone in the last 24 hours (zero when nothing), which `put`
 *  stamps on a live document for the database's own check (`stampShared`, #1464). */
export function guardShared(written: Log, log: () => Log, t: number, workspace: 'live' | 'sandbox', guarded = false): number {
  const on = sharedOn(workspace, guarded);
  const set = written.find((e) => e.type === 'AGENT_SHARED_LIMIT_SET') as Extract<KernelEvent, { type: 'AGENT_SHARED_LIMIT_SET' }> | undefined;
  if (set) {
    if (!on) throw new Error('The limit all agents share cannot be set in the live workspace here, because this store does not check it itself. Nothing in the live workspace spends money alone.');
    if (written.length !== 1 || set.actor === 'system' || isDesk(set.actor) || !amount(set.perDayInr)) throw new Error('The limit all agents share is an amount of zero or more, set on its own by an admin.');
  }
  const steps = written.filter(alone);
  if (!steps.length) return 0;
  const before = log();
  // a step dated outside the present would escape the 24 hours; one already on record is only being written again
  if (steps.some((e) => Math.abs(e.recordedAt - t) > 5 * 60_000 && !before.some((x) => x.id === e.id))) throw new Error('A step taken alone must carry the present time.');
  // a desk's own spending is counted from the record of the job; anything else no part counts, so it cannot be held to the limit
  if (steps.some((e) => SPENDS.has(e.type) && e.type !== 'TENDER_SENT' && e.type !== 'MITIGATION') && !written.some((e) => e.type === 'AGENT_DONE' && e.alone)) throw new Error('What this spends is not counted for any agent, so a person must do it.');
  const was = sharedSpent(before, t);
  const now = sharedSpent([...before, ...written], t);
  if (now === was && Number.isFinite(was)) return 0; // it costs nothing, or is counted already
  // where the store does not check the limit, a live one counts for nothing, however it was written
  const { perDayInr } = on ? sharedLimit(before) : { perDayInr: 0 };
  if (!(perDayInr > 0)) throw new Error('No limit shared by all agents is set, so a person must approve what spends money.');
  if (!(now <= perDayInr)) throw new Error(`${overShared(perDayInr, was)} A person must approve it.`);
  return now - was;
}

/**
 * The database adds up what agents spent alone from a stamp on each live document that holds such a step (#1464):
 * `aloneInr`, beside `kind`. A batch too big for one document goes as parts (`fitDoc`), so the whole amount goes on the
 * first part that holds a step taken alone and zero on the others, and it is counted once.
 */
export function stampShared<D extends { path: string; data: Record<string, unknown> }>(parts: D[], aloneInr: number): D[] {
  let left = aloneInr;
  return parts.map((p) => {
    const d = p.data as { kind?: string; event?: KernelEvent; events?: KernelEvent[] };
    const evs = d.kind === 'event' && d.event ? [d.event] : d.kind === 'batch' && Array.isArray(d.events) ? d.events : [];
    if (!evs.some(alone)) return p;
    const here = left;
    left = 0;
    return { ...p, data: { ...p.data, aloneInr: here } };
  });
}
