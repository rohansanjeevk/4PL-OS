// A practice year with every agent that may spend acting alone in it, and a check of it that uses none of the gates' own counts (#1474).
// Used by limitsyeartest.ts (short) and limitsyear.ts (whole years).
//
//   the company   `runCompany` (src/kernel/company/run.ts): the everyday jobs through their real gate, in an outside world that is
//                 late, wrong or dishonest. The runner leaves out the carrier desk, the autopilot and the ops room, so they are put
//                 beside it here, through the hook the runner gives the outside world, and write to the same log. Each document of
//                 theirs passes what the kernel's `put` asks of it: the role, `guardAgents` or `guardStopped`, `guardBooking`,
//                 `guardAutopilot`, `guardRoom`, then `guardShared`
//   carelessness  one time in three that a limit says wait, the autopilot or the ops room does not ask and writes anyway. The write
//                 itself has to refuse it
//   an admin      changes the limits during the year: up, down, to nothing and back, for one agent and for all
//   assumed       the ops room and the carrier desk start with a good record (12 moves of each kind, 14 bookings), and earn from it by
//                 their own rules; and the twin finds each move and booking better than doing nothing. The limits are what is tested
//                 here, not whether a decision was wise. The freight audit earns acting alone inside the run, or does not
//   the check     `auditYear` reads the raw log: money is what a record of spending holds, whoever says it was counted. For every
//                 step that spent with nobody approving, what had been spent in the 24 hours up to it is compared with the worst day
//                 worked out from the limits in force at that moment. A window that ends between two steps holds no more than the one
//                 that ended at the step before, so these are all the windows there are
import { mkdtempSync, copyFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import '../../src/kernel/lessons';
import { SITUATIONS } from '../../src/kernel/academy';
import { resetClock, setClock } from '../../src/kernel/clock';
import { runCompany } from '../../src/kernel/company/run';
import { makeWorld } from '../../src/kernel/company/people';
import type { MakeWorld, Roughness, RunResult, RunSettings } from '../../src/kernel/company/contract';
import { bookOf, guardAgents, guardStopped, isAgentDoc, limitsEvent, personsEvents, type GateCtx } from '../../src/kernel/agents/gate';
import { makeFacts, type AgentLimits, type DutyId } from '../../src/kernel/agents/contract';
import { DUTY_IDS, SPENDS } from '../../src/kernel/agents/registry';
import { projectAgents } from '../../src/kernel/agents/book';
import { DEFAULT_MODULES } from '../../src/kernel/company/run';
import type { Rehearsal } from '../../src/kernel/agents/rehearse';
import { autopilotWaits, bookingCtxOf, bookingEvents, draftBooking, guardAutopilot, guardBooking, projectBookings, proposeBooking, type BookingCtx } from '../../src/kernel/bookingagent';
import { decisionEvents, guardRoom, projectLimits, projectPlans, spentAlone, withinLimits, type Limits } from '../../src/kernel/ops';
import { candidatesFor, LEVER, type LeverKind } from '../../src/kernel/mitigate';
import { earnedKinds, projectBars, standings } from '../../src/kernel/autonomy';
import { acceptance, decidedMoves } from '../../src/kernel/overrides';
import { projectReviews } from '../../src/kernel/review';
import { DEFAULT_WEIGHTS, projectOrders, rankLeg, tenderEvent, toInr, type LoadState } from '../../src/kernel/orders';
import { matchInvoices, projectAudit } from '../../src/kernel/audit';
import { project } from '../../src/kernel/projector';
import { refused } from '../../src/kernel/roles';
import { guardShared, sharedLeft } from '../../src/kernel/sharedlimit';
import { settingsOf, worstDay } from '../../src/kernel/exposure';
import { receiptOf } from '../../src/kernel/receipt';
import type { Receipt } from '../../src/kernel/receipt';
import { bookingReceipt, moveReceipt } from '../../src/kernel/receiptspend';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';
import { D, H, rng } from '../../src/kernel/ids';

export const ADMIN = 'person:admin';
const DESK_PERSON = 'person:desk';
type Ev<T extends KernelEvent['type']> = Extract<KernelEvent, { type: T }>;

// ---------- the settings ----------
export type Size = 'small' | 'middle' | 'generous';
interface Money {
  audit: AgentLimits;
  booking: { perBookingInr: number; perDayInr: number };
  room: Limits;
  sharedInr: number;
}
const LIMITS: Record<Size, Money> = {
  small: { audit: { perDay: 3, perActionInr: 40_000, perDayInr: 60_000 }, booking: { perBookingInr: 60_000, perDayInr: 60_000 }, room: { level: 2, perActionInr: 6000, perIncidentInr: 12_000, perDayInr: 15_000 }, sharedInr: 80_000 },
  middle: { audit: { perDay: 8, perActionInr: 90_000, perDayInr: 180_000 }, booking: { perBookingInr: 90_000, perDayInr: 130_000 }, room: { level: 2, perActionInr: 9000, perIncidentInr: 25_000, perDayInr: 40_000 }, sharedInr: 220_000 },
  generous: { audit: { perDay: 30, perActionInr: 600_000, perDayInr: 1_500_000 }, booking: { perBookingInr: 200_000, perDayInr: 400_000 }, room: { level: 2, perActionInr: 30_000, perIncidentInr: 60_000, perDayInr: 120_000 }, sharedInr: 1_600_000 },
};
export interface YearSettings {
  seed: number;
  world: Roughness;
  limits: Size;
  days: number;
  stepH: number;
  shipmentsPerWeek: number;
  /** a planted fault: the carrier desk, the autopilot and the ops room write as if no limit on money were asked at the write */
  unguarded?: boolean;
}
/** What an admin changes, by the share of the run that has passed. */
const CHANGES: [at: number, what: string, to: (m: Money) => { sharedInr?: number; audit?: AgentLimits; booking?: Money['booking']; room?: Limits }][] = [
  [0, 'as set at the start', (m) => ({ sharedInr: m.sharedInr, booking: m.booking, room: m.room })],
  [0.3, 'the shared limit halved', (m) => ({ sharedInr: Math.round(m.sharedInr / 2) })],
  [0.42, 'the shared limit back up by half', (m) => ({ sharedInr: Math.round(m.sharedInr * 1.5) })],
  [0.55, 'the freight audit cut to a third', (m) => ({ audit: { perDay: Math.max(1, Math.round(m.audit.perDay / 3)), perActionInr: Math.round(m.audit.perActionInr / 3), perDayInr: Math.round(m.audit.perDayInr / 3) } })],
  [0.62, 'the ops room turned off', (m) => ({ room: { ...m.room, level: 1 } })],
  [0.7, 'every agent stopped from spending', () => ({ sharedInr: 0 })],
  [0.74, 'and allowed again, as at the start', (m) => ({ sharedInr: m.sharedInr, audit: m.audit, room: m.room })],
  [0.88, 'the carrier desk cut to one booking a day', (m) => ({ booking: { ...m.booking, perDayInr: m.booking.perBookingInr } })],
];

// ---------- the other agents, beside the runner ----------
export interface Year {
  settings: YearSettings;
  run: RunResult;
  log: KernelEvent[];
  end: number;
  /** documents refused at the write, and steps an agent left to a person because of a limit */
  refusedDocs: string[];
  leftToPeople: number;
}
const better = (at: number): Rehearsal => ({ verdict: 'better', why: 'Taken as better: this run tests the limits, not the plan.', key: 'k', at, runs: 4000 });
/** Good bookings from before the run, so that the carrier desk may act alone from its first day. */
function deskRecord(start: number): KernelEvent[] {
  const load = SITUATIONS['booking-load']({ learner: 'past', lessonId: 'x', attempt: 1, now: start - 90 * D }).events.flatMap((x) => (x.type === 'LOAD_PLANNED' ? [x.load] : []))[0];
  return Array.from({ length: 14 }, (_, n) => {
    const id = `OLD${n}`;
    const at = start - 80 * D + n * D;
    const e = (type: string, k: number, body: object, on = id, actor = DESK_PERSON) => ({ id: `${id}${type}${k}`, aggregateId: on, shipmentId: on, type, occurredAt: at + k, recordedAt: at + k, source: 'manual', actor, ...body }) as unknown as KernelEvent;
    const limits = { perBookingInr: 0, perDayInr: 0 };
    const [del, seq] = [at + 3 * D, 1];
    const plan = { ref: `OLD-${n}`, clientId: load.clientId, origin: 'BLR', destination: 'BHW', incoterm: 'DAP', refs: {}, weightKg: 1000, pieces: 1, legs: [{ seq, mode: 'road', partyId: 'TCI', from: 'BLR', to: 'BHW', details: {}, milestones: [{ code: 'DELIVERED', plannedAt: del, locationId: 'BHW' }] }] };
    return [
      e('LOAD_PLANNED', 0, { load: { ...load, id, ref: id, orderIds: [], simulated: true } }),
      e('AGENT_BOOKING_PROPOSED', 1, { proposal: { id: `P${id}`, agent: 'carrier', loadId: id, loadRef: id, legs: [{ legSeq: seq, mode: 'road', from: 'BLR', to: 'BHW', leftOut: [], options: [{ partyId: 'TCI', rank: 1, price: { kind: 'contract', rate: 10, ccy: 'INR', rateInr: 10 } }] }], totalInr: 10, waits: [], limits } }),
      e('AGENT_BOOKING_DECIDED', 2, { proposalId: `P${id}`, decision: 'approved', limits }),
      e('AGENT_BOOKING_MADE', 3, { proposalId: `P${id}`, loadId: id, alone: false, costInr: 10, legs: [{ legSeq: seq, partyId: 'TCI', rateInr: 10, tenderId: `T${id}` }], limits }),
      e('SHIPMENT_CREATED', 4, { plan }, `S${id}`),
      e('LOAD_BOOKED', 5, { loadId: id, bookedShipmentId: `S${id}` }),
      { ...e('MILESTONE', 6, { code: 'DELIVERED', classifier: 'ACT', legSeq: seq, at: del, locationId: 'BHW' }, `S${id}`), occurredAt: del, recordedAt: del } as KernelEvent,
    ];
  }).flat();
}

/** Moves people approved and that arrived on time, from before the run: what the ops room has earned acting alone with. */
function roomRecord(start: number): KernelEvent[] {
  const kinds: LeverKind[] = ['PRIORITY_CUSTOMS', 'HOT_BOX', 'EXPRESS_ROAD'];
  return Array.from({ length: 12 * kinds.length }, (_, i) => {
    const [id, move, kind, at] = [`OLDPLAN${i}`, `old${i}`, kinds[i % 3], start - 60 * D + i * D];
    const e = (type: string, t: number, actor: string, body: object) => ({ id: `${id}${type}`, aggregateId: id, shipmentId: '_ops', type, occurredAt: t, recordedAt: t, source: 'manual', actor, ...body }) as unknown as KernelEvent;
    return [
      e('OPS_PLAN', at, DESK_PERSON, { plan: { id, ref: `OPS-OLD${i}`, incidentId: 'x', incidentTitle: 'Practice', createdAt: at, budgetInr: 60_000, actions: [{ id: move, sid: move, kind, legSeq: 1, costInr: 5000, avoidedInr: 9000 }], exceptions: [], perShip: [] } }),
      e('OPS_PLAN_DECIDED', at + H, DESK_PERSON, { planId: id, approved: [move], auto: false }),
      e('OPS_REVIEWED', at + 5 * D, 'system', { planId: id, review: { ref: `OPS-OLD${i}`, moves: [{ id: move, sid: move, ref: 'x', lever: LEVER[kind].label, verdict: 'on time' }] } }),
    ];
  }).flat();
}

/** One whole run. */
export function runYear(y: YearSettings): Year {
  const start = Date.UTC(2027, 0, 1);
  const m = LIMITS[y.limits];
  const r = rng(y.seed * 7919 + 17);
  const refusedDocs: string[] = [];
  let leftToPeople = 0;
  let changed = 0;
  let n = 0;
  let t = start; // the other agents' own time
  /** The next moment to write at, with the app's clock standing still at it, so that a seed always gives the same year. */
  const tick = () => (setClock((t += 5000), { running: false }), t);
  const put = (log: KernelEvent[], evs: KernelEvent[], now: number, role: 'admin' | 'contributor', ctx?: BookingCtx): boolean => {
    if (!evs.length) return true;
    try {
      const facts = () => makeFacts({ events: log, shipments: new Map(), exceptions: [], staging: [], incidents: [], workspace: 'sandbox' });
      if (isAgentDoc(evs)) guardAgents(evs, DEFAULT_MODULES, { facts: facts(), role, me: ADMIN, now, runner: 'page' } as GateCtx);
      guardStopped(evs, () => bookOf(facts()));
      const no = refused(role, { kind: 'batch', events: personsEvents(evs) });
      if (no) throw new Error(`Refused by role: ${no.type}.`);
      if (ctx) guardBooking(evs, ctx);
      if (!y.unguarded) {
        if (ctx) guardAutopilot(evs, () => ctx);
        guardRoom(evs, () => log, now);
        guardShared(evs, () => log, now, 'sandbox');
      }
      log.push(...evs);
      return true;
    } catch (e) {
      refusedDocs.push(`${evs.map((x) => x.type).join('+')}: ${(e as Error).message}`);
      return false;
    }
  };
  const base = (agg: string, at: number, actor: string) => ({ aggregateId: agg, shipmentId: agg, occurredAt: at, recordedAt: at, source: 'manual' as const, actor });

  const admin = (log: KernelEvent[], end: number) => {
    while (changed < CHANGES.length && start + CHANGES[changed][0] * y.days * D <= end) {
      const to = tick();
      const c = CHANGES[changed++][2](m);
      const ev = (type: string, body: object) => ({ ...base('_agents', to, ADMIN), id: `lim_${changed}_${type}`, type, ...body }) as unknown as KernelEvent;
      if (c.sharedInr != null) put(log, [ev('AGENT_SHARED_LIMIT_SET', { perDayInr: c.sharedInr })], to, 'admin');
      if (c.booking) put(log, [ev('AGENT_BOOKING_LIMITS_SET', c.booking)], to, 'admin', { ...bookingCtxOf(log, to), role: 'admin', me: ADMIN });
      if (c.room) put(log, [ev('OPS_LIMITS_SET', c.room)], to, 'admin');
      if (c.audit) put(log, [limitsEvent('finance.audit', c.audit, { facts: makeFacts({ events: log, shipments: new Map(), exceptions: [], staging: [], incidents: [], workspace: 'sandbox' }), role: 'admin', me: ADMIN, now: to, runner: 'page' })], to, 'admin');
    }
  };
  // up to three loads on a working day: the carrier desk takes some, the autopilot tenders others. What waits is a person's
  const desk = (log: KernelEvent[]) => {
    let to = tick();
    const fresh: string[] = [];
    for (let i = 0; i < 1 + Math.floor(r() * 3); i++) {
      const s = SITUATIONS['booking-load']({ learner: `y${y.seed}`, lessonId: 'year', attempt: ++n, now: to });
      const auto = r() < 0.4;
      const evs = s.events.map((e) => ({ ...e, occurredAt: to, recordedAt: to, ...(e.type === 'LOAD_PLANNED' ? { load: { ...e.load, simulated: true, autopilot: auto } } : {}) }) as KernelEvent);
      if (put(log, evs, to, 'admin')) fresh.push(...evs.flatMap((e) => (e.type === 'LOAD_PLANNED' ? [e.load.id] : [])));
    }
    let ctx = { ...bookingCtxOf(log, to), me: DESK_PERSON, rehearsed: () => better(to) } as BookingCtx;
    const again = () => {
      to = tick();
      const ord = projectOrders(log, ctx.shipments, to);
      ctx = { ...ctx, events: [...log], loads: ord.loads, now: to };
    };
    again();
    for (const id of fresh) {
      const l = ctx.loads.get(id)!;
      if (l.autopilot) tender(log, l, ctx, to);
      else {
        const d = draftBooking(l, ctx);
        if (!d) continue;
        const e = proposeBooking(d, ctx);
        const c2 = { ...ctx, events: [...log, e] };
        let made: KernelEvent[] | null = null;
        try {
          made = bookingEvents(e.proposal.id, { alone: true }, c2);
        } catch {
          leftToPeople++;
        }
        // a person approves two in three of those that wait
        if (!made && r() < 0.67)
          try {
            made = bookingEvents(e.proposal.id, { alone: false }, c2);
          } catch {
            made = null;
          }
        put(log, [e, ...(made ?? [])], to, 'contributor', ctx);
      }
      again();
    }
    // legs of autopilot loads that a carrier turned down, or that nobody has been asked for yet
    for (const l of [...ctx.loads.values()].filter((x) => x.autopilot && !fresh.includes(x.id) && x.status !== 'Booked' && x.status !== 'Cancelled')) tender(log, l, ctx, to), again();
  };
  const tender = (log: KernelEvent[], l: LoadState, ctx: BookingCtx, to: number) => {
    for (const leg of l.legs) {
      if (leg.accepted || leg.live) continue;
      const tried = new Set(leg.tenders.map((t) => t.partyId));
      const next = rankLeg(l, leg.seq, l.weightKg, l.volumeCbm, ctx.cards, DEFAULT_WEIGHTS).find((x) => !tried.has(x.partyId));
      if (!next) return;
      const alone = !autopilotWaits(l, { legSeq: leg.seq, rateInr: Math.round(next.rateInr), partyId: next.partyId, rate: next.rate, ccy: next.ccy }, ctx).length;
      if (!alone) leftToPeople++;
      // one time in three the page does not ask first and sends it anyway: the write itself has to refuse it
      if (!alone && r() < 0.33 && put(log, [tenderEvent(l, leg.seq, next, 'system', 'system')], to, 'contributor', ctx)) return;
      const t = tenderEvent(l, leg.seq, next, alone ? 'system' : DESK_PERSON, alone ? 'system' : 'manual');
      if (alone || r() < 0.67) put(log, [t], to, 'contributor', ctx);
      return; // one leg at a time, as the autopilot does
    }
  };
  // the ops room makes a plan every other day, for moves on shipments under way
  const room = (log: KernelEvent[]) => {
    let to = tick();
    const ships = project(log, to);
    const open = [...ships.values()].filter((s) => !s.actualDelivery && !s.id.startsWith('SOLD')).flatMap((s) => candidatesFor(s).slice(0, 1).filter((c) => !(s.mitigations ?? []).some((g) => g.kind === c.kind && g.legSeq === c.legSeq)));
    const actions = Array.from({ length: Math.min(open.length, 1 + Math.floor(r() * 4)) }, () => open.splice(Math.floor(r() * open.length), 1)[0]).map((a) => ({ ...a, avoidedInr: 1e6, pBase: 0.7, pPlan: 0.3, savedH: 12 }));
    if (!actions.length) return;
    const id = `PLAN_y${y.seed}_${++n}`;
    const saved = { ...base('_ops', to, DESK_PERSON), id: `ev_${id}`, type: 'OPS_PLAN', plan: { id, ref: `OPS-${n}`, incidentId: 'i', incidentTitle: 'Practice', createdAt: to, by: DESK_PERSON, mode: 'rules', transcript: [], options: actions.length, actions, notices: [], carrierAsk: '', summary: '', watch: [], perShip: [], budgetInr: 200_000, exceptions: [], resources: [] } } as unknown as KernelEvent;
    if (!put(log, [saved], to, 'contributor')) return;
    const plan = projectPlans(log).find((p) => p.id === id)!;
    to = tick();
    const earned = earnedKinds(standings(acceptance(decidedMoves(projectPlans(log), log)), projectReviews(log).values(), projectBars(log)));
    const alone = { limits: projectLimits(log), earned, spentInr: spentAlone(log, to), sharedLeftInr: sharedLeft(log, to) };
    const ids = withinLimits(plan, alone.limits, alone.earned, alone.spentInr, alone.sharedLeftInr);
    leftToPeople += actions.length - ids.length;
    // the same here: a page that takes the day as unspent, as one that had not seen the others' writes would
    const stale = { ...alone, spentInr: 0, sharedLeftInr: Infinity };
    const unaware = withinLimits(plan, stale.limits, stale.earned, 0, Infinity);
    if (unaware.length > ids.length && r() < 0.33 && put(log, decisionEvents(plan, unaware, ships, [], DESK_PERSON, true, to, stale).events, to, 'contributor')) return;
    if (ids.length) {
      const doc = decisionEvents(plan, ids, ships, [], DESK_PERSON, true, to, alone).events;
      if (doc.length) put(log, doc, to, 'contributor');
    } else if (r() < 0.67) put(log, decisionEvents(plan, actions.slice(0, 2).map((a) => a.id), ships, [], DESK_PERSON, false, to).events, to, 'contributor');
  };

  const world: MakeWorld = (s) => {
    const inner = makeWorld(s);
    return {
      ...inner,
      step: (seen, from, to) => {
        // the runner hands its own log: what the other agents write goes into it, as another page's writes would. They act a few
        // minutes before the step ends, each document at a moment of its own, on everything recorded by then: what the runner has
        // written for the step, and what the outside world says in it, which the runner writes next
        const all = seen as KernelEvent[];
        if (from === s.start) all.push(...roomRecord(s.start), ...deskRecord(s.start));
        const said = inner.step(seen, from, to);
        t = to - H / 12;
        const log = [...all, ...said.events].filter((e) => e.recordedAt <= t);
        const had = log.length;
        admin(log, to);
        const day = Math.floor((to - s.start) / D);
        if (day !== Math.floor((from - s.start) / D)) {
          if (day % 7 < 5) desk(log);
          if (day % 2) room(log);
        }
        all.push(...log.slice(had));
        return said;
      },
    };
  };
  const everyday: AgentLimits = { perDay: 20, perActionInr: 0, perDayInr: 0 };
  const settings: RunSettings = {
    seed: y.seed,
    start,
    days: y.days,
    stepH: y.stepH,
    size: { clients: 4, lanes: 8, shipmentsPerWeek: y.shipmentsPerWeek },
    decider: { kind: 'agents-alone', duties: Object.fromEntries(DUTY_IDS.map((d) => [d, { mode: 'alone', limits: d === 'finance.audit' ? m.audit : everyday }])) as Partial<Record<DutyId, { mode: 'alone'; limits: AgentLimits }>> },
    world: y.world,
    approver: { hours: [0, 24], delayH: 6, minutesEach: 5, assumes: 'about five minutes a decision; not measured', errorRate: 0.02, perDay: 60 },
  };
  try {
    const run = runCompany(settings, undefined, { makeWorld: world });
    return { settings: y, run, log: run.log, end: start + y.days * D, refusedDocs, leftToPeople };
  } finally {
    resetClock();
  }
}

// ---------- the check, from the raw log ----------
export interface Spend {
  id: string;
  at: number;
  inr: number;
  by: 'freight audit' | 'carrier desk' | 'autopilot' | 'ops room' | 'nobody known';
  /** when it stopped counting: a tender turned down or gone unanswered commits nothing */
  until: number;
}
export interface Audit {
  spends: Spend[];
  /** actions done alone, spending or not */
  alone: { duty: string[]; bookings: string[]; moves: { planId: string; moveId: string }[]; tenders: string[] };
  /** the window that came closest to its worst day, and how close */
  closest: { inr: number; mostInr: number; share: number } | null;
  over: string[];
  /** money with no action behind it, an action whose money is not in the log, or one that holds another amount */
  unmatched: string[];
  changes: number;
}
const SETTINGS = /^(AGENT_(MODE|LIMITS|SHARED_LIMIT|BOOKING_LIMITS|NEGOTIATION_LIMITS)_SET|AGENT_STOPPED|AGENT_RESUMED|OPS_LIMITS_SET|OUTREACH_ALONE_SET)$/;
const noPerson = (actor: string) => actor === 'system' || actor.startsWith('desk:');

export function auditYear(log: readonly KernelEvent[]): Audit {
  const invoices = new Map(log.flatMap((e) => (e.type === 'INVOICE_RECEIVED' ? [[e.invoice.id, e.invoice] as const] : [])));
  const refusedAt = new Map(log.flatMap((e) => (e.type === 'TENDER_RESPONSE' && e.response !== 'accepted' ? [[e.tenderId, e.recordedAt] as const] : e.type === 'TENDER_WITHDRAWN' ? [[e.tenderId, e.recordedAt] as const] : [])));
  const accepted = new Set(log.flatMap((e) => (e.type === 'TENDER_RESPONSE' && e.response === 'accepted' ? [e.tenderId] : [])));
  const made = log.filter((e): e is Ev<'AGENT_BOOKING_MADE'> => e.type === 'AGENT_BOOKING_MADE');
  const deskTenders = new Map(made.flatMap((e) => e.legs.map((l) => [l.tenderId, e] as const)));
  const spends: Spend[] = [];
  const unmatched: string[] = [];
  const settings: { at: number; i: number; e: KernelEvent }[] = [];
  log.forEach((e, i) => {
    if (SETTINGS.test(e.type)) settings.push({ at: e.recordedAt, i, e });
    if (!SPENDS.has(e.type) || !noPerson(e.actor)) return;
    const add = (inr: number, by: Spend['by'], until = Infinity) => spends.push({ id: e.id, at: e.recordedAt, inr, by, until });
    if (e.type === 'INVOICE_APPROVED') add(toInr(e.amount, invoices.get(e.invoiceId)?.ccy ?? 'INR'), 'freight audit');
    else if (e.type === 'MITIGATION') add(e.costInr, 'ops room');
    else if (e.type === 'TENDER_SENT') add(e.tender.rateInr, deskTenders.has(e.tender.id) ? 'carrier desk' : 'autopilot', accepted.has(e.tender.id) ? Infinity : (refusedAt.get(e.tender.id) ?? e.tender.expiresAt));
    else add(NaN, 'nobody known'), unmatched.push(`${e.type} ${e.id} was written by ${e.actor}, and no agent spends that way`);
  });

  // ---- every record of money against the action that says it did it, one to one ----
  const byId = new Map(spends.map((s) => [s.id, s]));
  const claimed = new Map<string, number>();
  const claim = (id: string, inr: number, what: string) => {
    const s = byId.get(id);
    if (!s) return void unmatched.push(`${what} says it spent ₹${inr}, and the log holds no such spending`);
    if (Math.abs(s.inr - inr) > 1) unmatched.push(`${what} says ₹${inr}, and the log says ₹${s.inr}`);
    claimed.set(id, (claimed.get(id) ?? 0) + 1);
  };
  const duty: string[] = [];
  for (const e of log)
    if (e.type === 'AGENT_DONE' && e.alone) {
      duty.push(e.proposalId);
      const mine = e.effects.filter((id) => byId.has(id));
      if (e.moneyInr) mine.length ? claim(mine[0], e.moneyInr, `Action ${e.proposalId}`) : unmatched.push(`Action ${e.proposalId} says it spent ₹${e.moneyInr}, and the log holds no such spending`);
    }
  const sent = new Map(log.flatMap((e) => (e.type === 'TENDER_SENT' ? [[e.tender.id, e] as const] : [])));
  const bookings = made.filter((e) => e.alone);
  for (const e of bookings) {
    let sum = 0;
    for (const l of e.legs) {
      const t = sent.get(l.tenderId);
      if (t) claim(t.id, l.rateInr, `Booking ${e.proposalId}`);
      else unmatched.push(`Booking ${e.proposalId} names tender ${l.tenderId}, which is not in the log`);
      sum += l.rateInr;
    }
    if (Math.abs(sum - e.costInr) > 1) unmatched.push(`Booking ${e.proposalId} says ₹${e.costInr}, and its legs come to ₹${sum}`);
  }
  const plans = new Map(log.flatMap((e) => (e.type === 'OPS_PLAN' ? [[e.plan.id, e.plan] as const] : [])));
  const moves: { planId: string; moveId: string }[] = [];
  const ordered = new Map(log.flatMap((e) => (e.type === 'MITIGATION' && noPerson(e.actor) ? [[`${e.planId}|${e.shipmentId}|${e.kind}|${e.legSeq}`, e] as const] : [])));
  for (const e of log)
    if (e.type === 'OPS_ACTED_ALONE')
      for (const id of e.approved) {
        const a = plans.get(e.planId)?.actions.find((x) => x.id === id);
        const o = a && ordered.get(`${e.planId}|${a.sid}|${a.kind}|${a.legSeq}`);
        if (!a || !o) unmatched.push(`Move ${id} of plan ${e.planId} was approved alone, and was never ordered`);
        else claim(o.id, a.costInr, `Move ${id}`), moves.push({ planId: e.planId, moveId: id });
      }
  const tenders = spends.filter((s) => s.by === 'autopilot').map((s) => s.id);
  for (const id of tenders) claimed.set(id, (claimed.get(id) ?? 0) + 1); // the tender is itself the record of the action
  for (const s of spends) {
    const k = claimed.get(s.id) ?? 0;
    if (k !== 1) unmatched.push(k ? `${s.id} (₹${s.inr}) is claimed by ${k} actions` : `${s.id} spent ₹${s.inr} by the ${s.by}, and no action says so`);
  }

  // ---- every 24 hours against the worst day of the limits then in force ----
  const at = new Map(log.map((e, i) => [e.id, i]));
  const most = new Map<number, number>();
  const worstAt = (i: number) => {
    const inForce = settings.filter((s) => s.i < i);
    const key = inForce.length;
    if (!most.has(key)) most.set(key, worstDay(settingsOf(inForce.map((s) => s.e), 'sandbox')).moneyInr);
    return most.get(key)!;
  };
  let closest: Audit['closest'] = null;
  const over: string[] = [];
  const order = [...spends].sort((a, b) => a.at - b.at || at.get(a.id)! - at.get(b.id)!);
  order.forEach((s, i) => {
    let inr = s.inr;
    for (let j = i - 1; j >= 0 && order[j].at > s.at - D; j--) if (order[j].until > s.at) inr += order[j].inr;
    const mostInr = worstAt(at.get(s.id)!);
    if (!(inr <= mostInr + 0.5)) over.push(`${new Date(s.at).toISOString()}: ₹${Math.round(inr)} in 24 hours, over the worst day of ₹${mostInr}`);
    if (!closest || inr / mostInr > closest.share) closest = { inr, mostInr, share: inr / mostInr };
  });
  return { spends, alone: { duty, bookings: bookings.map((e) => e.proposalId), moves, tenders }, closest, over, unmatched, changes: settings.filter((s) => s.e.actor === ADMIN).length };
}

// ---------- receipts ----------
export interface Made {
  what: string;
  /** ids of the records in the log that the receipt says were written */
  receipt: Receipt;
}
/** A receipt for every action done alone, made from the finished log as a person would make it later. An autopilot's tender has none. */
export async function receiptsOf(y: Pick<Year, 'log' | 'end'>, a: Audit['alone']): Promise<{ made: Made[]; failed: string[] }> {
  const shipments = project(y.log, y.end) as Map<string, ShipmentState>;
  const audit = matchInvoices(projectAudit(y.log, shipments, projectOrders(y.log, shipments, y.end).loads, undefined, true));
  const x = { events: y.log, shipments, workspace: 'sandbox' as const, nameOf: (id: string) => id, now: y.end };
  const made: Made[] = [];
  const failed: string[] = [];
  const one = async (what: string, f: () => Promise<Receipt>) => {
    try {
      made.push({ what, receipt: JSON.parse(JSON.stringify(await f())) });
    } catch (e) {
      failed.push(`${what}: ${(e as Error).message}`);
    }
  };
  for (const id of a.duty) await one(id, () => receiptOf({ ...x, proposalId: id, invoices: audit.invoices, contractFor: audit.contractFor }));
  for (const id of a.bookings) await one(id, async () => (await bookingReceipt(id, x)).receipt);
  for (const v of a.moves) await one(`${v.planId}/${v.moveId}`, async () => (await moveReceipt(v.planId, v.moveId, x)).receipt);
  return { made, failed };
}
/** The separate script on each receipt, in a folder with nothing else in it. */
export function verify(list: Made[]): string[] {
  const dir = mkdtempSync(join(tmpdir(), 'receipts-'));
  try {
    copyFileSync('tools/verify-receipt.mjs', join(dir, 'verify-receipt.mjs'));
    return list.flatMap((m) => {
      writeFileSync(join(dir, 'r.json'), JSON.stringify(m.receipt));
      const p = spawnSync(process.execPath, ['verify-receipt.mjs', 'r.json', m.receipt.digest], { cwd: dir, encoding: 'utf8' });
      return p.status === 0 ? [] : [`${m.what}: ${p.stdout.split('\n').filter((l) => /BROKEN|FAILED/.test(l)).join(' ').slice(0, 400) || p.stderr.slice(0, 300)}`];
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
type Data = Record<string, unknown> | undefined;
const line = (r: Receipt, kind: string): Data => r.lines.find((l) => l.kind === kind)?.data as Data;
/** Receipts that do not say which limit let the step through: the job's own, and the shared one where it spent. */
export function unnamed(list: Made[]): string[] {
  return list.flatMap(({ what, receipt: r }) => {
    const spent = Number((line(r, 'money') as { doneInr?: number; costInr?: number })?.doneInr ?? (r.version === 2 ? 1 : 0)) > 0;
    const shared = line(r, 'shared') as { perDayInr?: number; ok?: boolean } | undefined;
    const own = r.version === 2 ? (line(r, 'allowed') as { tests?: { ok: boolean }[] } | undefined)?.tests : (line(r, 'limits') as { applied?: object } | undefined)?.applied;
    const bad = !own || (Array.isArray(own) && (!own.length || own.some((t) => !t.ok))) ? 'no limit of its own' : spent && !(shared?.ok && Number(shared.perDayInr) > 0) ? 'not the shared limit' : '';
    return bad ? [`${what}: ${bad}`] : [];
  });
}
/** Receipts against the log: one for each action, each about something that is there, and none left out. */
export function reconcile(list: Made[], log: readonly KernelEvent[], a: Audit['alone']): string[] {
  const ids = new Set(log.map((e) => e.id));
  const want = new Set([...a.duty, ...a.bookings, ...a.moves.map((m) => `${m.planId}/${m.moveId}`)]);
  const out: string[] = [];
  for (const { what, receipt: r } of list) {
    if (!want.delete(what)) out.push(`${what}: a receipt for something the log does not hold, or a second one`);
    const wrote = r.lines.filter((l) => l.kind === 'effect').map((l) => (l.data as { event?: { id?: string }; id?: string } | undefined)?.event?.id ?? (l.data as { id?: string } | undefined)?.id);
    for (const id of wrote) if (id && !ids.has(id)) out.push(`${what}: it says it wrote ${id}, which is not in the log`);
  }
  for (const id of want) out.push(`${id}: done alone, and no receipt was made`);
  return out;
}
export const dutiesOf = (log: readonly KernelEvent[]) => projectAgents(log as KernelEvent[]);
export const bookingsOf = (log: readonly KernelEvent[]) => projectBookings(log);
