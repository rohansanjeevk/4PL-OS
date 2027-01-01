// The practice year's runner (#1374, epic #1373): one made-up company moved a step at a time on a clock of its own, in
// memory, with no browser. contract.ts holds the types and the rules every part keeps; this file is `RunCompany`.
//
//   each step   (from, to]: the simulator's new shipments, orders and tenders; the milestones that fell due (`dueEvents`);
//               the outside world's answers (`OutsideWorld.step`); then whoever decides. Exceptions are derived from the
//               log (`deriveExceptions`), as the app derives them
//   base flow   the same in all four ways: shipments the simulator books (`makePlan`), a share of the volume as orders,
//               loads and a first tender to the best-ranked carrier (`orders.ts`), a leg nobody took asked again a day
//               after the last answer, the best carrier again once all have said no (#1471), a load booked as a shipment once every
//               leg is accepted, milestones and papers (`dueEvents`, `paperEvents`), the sample rate cards and diesel prices
//               (`sampleSeed`), the clients' sample rates and each month's client invoices drafted and approved
//               (`draftInvoice`, written by 'sim': billing is not one of the decisions the four ways are compared on), and
//               the world. Simulator and world events are written one document each, as the app stores them
//   nobody      nothing more. No duty runs, nothing is decided
//   rules       the app's own rules raise what needs doing, and the stand-in person does it as a person would on the
//               screens: open exceptions acknowledged, chases from the outreach rules (`chaseCandidates`) drafted and
//               sent, invoices approved when the freight audit finds them clean and disputed on its flagged lines, Intake
//               items posted as read (`toEvents`), customs papers asked for before arrival where the readiness rule finds
//               them missing (`customsReadiness`, `askedEvent`; never from a client), and a leg whose tender was turned down or went unanswered tendered to
//               the next carrier (the autopilot's rule, `rankLeg`). No duty runs
//   agents      every duty through the real gate (`agents/gate.ts`), as the page runs them (`runAgents` in kernel.tsx):
//               `trialsNow` and the twin, `recordRun`, then `aloneNow` and `doneEvents` one at a time, then the stand-in
//               person's decisions through `decideEvents`. The Checker's rules run inside those calls, as in the app.
//               Claude's look (`claudeLook`) is not called: a run works with no AI (rule 3). Work that no duty covers is
//               done by the person as in `rules`: the chases a duty drafts are sent once the person approves them, a
//               customs chase the person approved is asked (`CUSTOMS_ASKED`), and the outreach rules' chases for late
//               shipments are drafted and sent, exactly as in `rules` (`ruleChases`, #1519: the app's own chasing is the
//               person's work on the Outreach screen, in every way where someone decides). The Carrier desk (`bookingagent.ts`) runs
//               every step as the page's `runBookingAgent` runs it: the loads that need a carrier, their bookings tried in
//               the twin, a proposal for each, booked alone only where nothing makes it wait (its limits start at zero and
//               the contract does not set them), and the person decides the rest as `decideBooking` does. It takes the place
//               of the person tendering a failed leg again. Its tenders are written on the run's clock, and the world's
//               carriers answer them (`carrierAnswers: 'outside'`, #1444): a booking made is a tender sent, not a carrier's yes
//
//   the gate    there is no kernel `put` in Node, so every write here goes through `put` below, which does what the
//               kernel's does for these events: `guardAgents` on an agent document, `guardStopped`, the role check, then
//               `guardBooking` and `guardNegotiation` on a Carrier desk document, `guardAutopilot`, then `guardShared`
//               (`refused`, a desk's own events carrying the admin's limit instead of a role). A refused document is not
//               written and goes in `RunResult.refusals` with the gate's own words, as does a booking the person approves
//               that the desk can no longer make (the leg was asked again meanwhile, or every carrier has said no). The
//               kernel's other guards do not apply to what a run writes: `guardTaught` (no routine is taught in a run) and
//               `guardRoom` (the ops room does not run)
//   result      `staging` is the Intake items as they ended, posted ones with `postedEventIds` (`settledStaging` for the
//               agents' posts, the person's own posts marked as the Intake screen marks them)
//   modules     the duties' modules are imported here statically, the same objects `registry.ts` loads, so a run stays
//               synchronous from start to end (a test holds the two equal). `opts.modules` replaces one: in that run the
//               replacement IS the agent's code, for the guard as for the runner, so a planted regression shows as worse
//               work, not as refusals
//   settings    a duty's mode and limits are written by the stand-in admin at the start, through the gate. `agents-propose`
//               with none given sets every duty to propose; `agents-alone` with none given sets every duty to act alone
//               with the limits left at zero, the app's default, so nothing is done alone. The limit every agent shares (#1459) is
//               set to what the given ones add up to, so a run's settings mean what they say. Nothing earned is seeded
//   the person  `OutsideWorld.decide` says when the stand-in reaches a waiting item and what they decide; the runner reaches
//               at most `approver.perDay` a day, oldest first. They act as 'person:stand-in', with the admin role only where
//               the action needs it (`needsAdmin`, e.g. approving an invoice), and the contributor role otherwise
//   time        everything is written at the step's time (`GateCtx.now`), which the gate holds to within five minutes.
//               No `Date.now()` and no unseeded random number: the same settings give the same log
//   state       `applyReference`, `applyLanes`, `applySla` and `setFx` are reset at the start of every run, and the run then
//               goes to its end without yielding. Two runs side by side need a worker each (`companyRun` in work/tasks.ts)
import type { ExceptionState, KernelEvent, MilestoneCode, ShipmentState } from '../types';
import { paperEvents } from '../practicepapers';
import { makeWorld } from './people';
import type { StagingItem } from '../intake';
import { paperRows, toEvents } from '../intake';
import { settledStaging } from '../agents/intakesettled';
import { factsKey, makeFacts, type AgentFacts, type AgentMode, type DutyId } from '../agents/contract';
import { answersIn, askedEvent, customsReadiness, projectAsked, type ChaseDraft } from '../customsready';
import { projectDocs } from '../docs';
import { projectBills } from '../etrade';
import { dutyTable } from '../sources';
import { DUTIES, DUTY_IDS } from '../agents/registry';
import { bookOf, decideEvents, doneEvents, guardAgents, guardStopped, isAgentDoc, limitsEvent, modeEvent, needsAdmin, personsEvents, recordRun, trialsNow, aloneNow, type GateCtx, type Modules } from '../agents/gate';
import { isStopped, type BookedProposal } from '../agents/book';
import { guardShared } from '../sharedlimit';
import { bookingArrival, bookingCtxOf, bookingEvents, bookingTrial, dueLoads, guardAutopilot, guardBooking, isBookingEvent, nextBooking, projectBookings, proposalWaits, proposeBooking, refuseBooking, trialKey, type BookingCtx } from '../bookingagent';
import { guardNegotiation, isNegotiationEvent } from '../negotiation';
import { rehearseAll, type Rehearsal, type Trial } from '../agents/rehearse';
import { financeAudit } from '../agents/finance';
import { LEAD_EXCEPTIONS } from '../agents/lead';
import { INTAKE_POST } from '../agents/intake';
import { CUSTOMS_READINESS } from '../agents/customsready';
import { negotiate } from '../agents/negotiate';
import planning from '../agents/planning';
import { refused, type Role } from '../roles';
import { projectGrowing } from '../projector';
import { deriveExceptions } from '../rules';
import { creationEvent, dueEvents, makePlan, bookLegs } from '../sim';
import { buildEquipment, DEFAULT_WEIGHTS, projectOrders, rankLeg, scorecards, setFx, tenderEvent, toInr, type LoadState, type Ranked } from '../orders';
import { conv, matchInvoices, projectAudit } from '../audit';
import { draftInvoice, projectBilling, revenueFor, sampleClientRates, type BillRow } from '../billing';
import { chaseCandidates, projectOutreach } from '../outreach';
import { sampleSeed } from '../samplecards';
import { fitSteps } from '../twin';
import { applyReference, CLIENTS, PARTY } from '../ref';
import { applyLanes } from '../lanes';
import { applySla } from '../sla';
import { projectReference } from '../work';
import { blockedCarriers, projectOnboarding } from '../onboarding';
import { PROFILES } from '../samplelanes';
import { D, H, evtId, hash, rng } from '../ids';
import type { DayMark, MakeWorld, OutsideWorld, PersonDecision, Refusal, RunResult, RunSettings, RunWatch, Truth, Waiting } from './contract';

/** Who the stand-in person writes as, in every way. */
export const PERSON = 'person:stand-in';
/** The share of the volume that comes as orders and tenders, rather than shipments the simulator books itself. */
export const TENDER_SHARE = 0.3;
/** The duties as `registry.ts` loads them, imported here so a run needs no await. */
export const DEFAULT_MODULES: Modules = {
  'carrier.negotiate': negotiate,
  'customs.readiness': CUSTOMS_READINESS,
  'finance.audit': financeAudit,
  'intake.post': INTAKE_POST,
  'lead.exceptions': LEAD_EXCEPTIONS,
  'planning.stock': planning,
};


export interface RunOpts {
  /** the outside world; people.ts (#1375) when not given. `quietWorld` below answers nothing */
  makeWorld?: MakeWorld;
  /** duty modules that replace the real ones in this run, e.g. a planted regression */
  modules?: Modules;
  /** false: work every projection out again whenever it is asked for, as before #1471, to show the kept ones change nothing */
  keep?: boolean;
}

// ---------- the quiet world ----------
/** When the stand-in person reaches an item that started waiting at `since`: `delayH` on, inside working hours. */
export function reachedAt(s: RunSettings, itemId: string, since: number): number {
  const a = s.approver;
  const r = rng(Number.parseInt(hash(`${s.seed}|reach|${itemId}`).slice(0, 8), 36) >>> 0);
  let t = since + a.delayH * (0.5 + r()) * H;
  const [from, to] = a.hours;
  const hour = (t % D) / H;
  if (hour < from) t = t - (t % D) + from * H;
  else if (hour >= to) t = t - (t % D) + D + from * H;
  return t;
}
/** A stand-in that knows no truth: the right answer is always to go ahead, and it errs at the approver's rate. */
export function standIn(s: RunSettings, item: Waiting, at: number): PersonDecision | null {
  const when = reachedAt(s, item.id, item.since);
  if (at < when) return null;
  const r = rng(Number.parseInt(hash(`${s.seed}|err|${item.id}`).slice(0, 8), 36) >>> 0);
  const wrong = r() < s.approver.errorRate;
  return { id: evtId('person', String(s.seed), item.id), at: when, decision: wrong ? 'refuse' : 'approve', wrong, minutes: s.approver.minutesEach };
}
/** The world that answers nothing: no carrier, client or broker says anything, and nothing is sent in. */
export const quietWorld: MakeWorld = (s) => ({ parties: [], step: () => ({ events: [], staging: [], truth: [] }), decide: (item, at) => standIn(s, item, at) });

// ---------- the company's book: what the simulator will send, worked out at the start ----------
interface Planned {
  /** when the simulator writes it */
  at: number;
  events: KernelEvent[];
}
const sim = (id: string, at: number) => ({ aggregateId: id, shipmentId: id, occurredAt: at, recordedAt: at, source: 'sim' as const, actor: 'sim' });
const shuffled = <T>(xs: T[], r: () => number) => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
/** The shipments and orders of the whole run, from the seed and the size alone. */
function companyBook(s: RunSettings): { planned: Planned[]; lanes: string[]; clients: string[] } {
  const r = rng((s.seed * 2654435761) >>> 0);
  const lanes = shuffled(PROFILES.filter((p) => p.id !== 'DC_FLOW').map((p) => p.id), r).slice(0, Math.max(1, s.size.lanes));
  const shippers = [...new Set(PROFILES.filter((p) => lanes.includes(p.id)).flatMap((p) => p.shippers))];
  const clients = shuffled(CLIENTS.map((c) => c.id).filter((id) => shippers.includes(id)), r).slice(0, Math.max(1, s.size.clients));
  const n = Math.round((s.size.shipmentsPerWeek * s.days) / 7);
  const end = s.start + s.days * D;
  const planned: Planned[] = [];
  const batch = (s.seed * 7 + 13) >>> 0;
  let idx = 0;
  for (let i = 0; i < n; i++) {
    // spread over the run, each created 2 to 6 days before it starts (makePlan), never before the run does
    const startAt = s.start + 6 * D + ((i + r()) / n) * Math.max(D, s.days * D - 6 * D);
    let made = makePlan(idx++, batch, s.start, 0, startAt);
    for (let tries = 0; tries < 400 && !(lanes.includes(made.plan.sim!.profile) && clients.includes(made.plan.clientId)); tries++) made = makePlan(idx++, batch, s.start, 0, startAt);
    if (made.createdAt > end) continue;
    const at = Math.max(s.start, made.createdAt);
    // the reference the sandbox gives a simulated shipment (kernel.tsx)
    const d = new Date(at);
    made.plan.ref = `4PL-${String(d.getUTCFullYear()).slice(2)}${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(i + 1).padStart(4, '0')}`;
    if (r() < TENDER_SHARE) {
      // an order and its load, tendered once the load is planned; booked as a shipment when every leg is accepted
      const oid = `O${hash(`${s.seed}:order:${i}`).slice(0, 9).toUpperCase()}`;
      const lid = `L${hash(`${s.seed}:load:${i}`).slice(0, 9).toUpperCase()}`;
      const weightKg = made.plan.weightKg;
      const volumeCbm = Math.max(1, Math.round(weightKg / 250));
      const laneId = made.plan.sim!.profile;
      const last = made.plan.legs[made.plan.legs.length - 1];
      const eta = last.milestones[last.milestones.length - 1].plannedAt;
      const order = { id: oid, ref: made.plan.refs.PO, clientId: made.plan.clientId, origin: made.plan.origin, destination: made.plan.destination, readyAt: startAt, requiredAt: Math.round(eta + 2 * D), incoterm: made.plan.incoterm, lines: (made.plan.lines ?? []).map((l) => ({ sku: l.sku, description: l.description, qty: l.qty, weightKg: Math.round(weightKg / Math.max(1, made.plan.lines!.length)), volumeCbm: 1 })), weightKg, volumeCbm };
      const load = { id: lid, ref: `LD-${hash(lid).slice(0, 5).toUpperCase()}`, clientId: order.clientId, orderIds: [oid], laneId, equipment: buildEquipment(laneId, weightKg, volumeCbm), startAt, simulated: true, autopilot: false };
      planned.push({ at, events: [{ ...sim(oid, at), id: evtId('sim', 'company', oid, 'ORDER'), type: 'ORDER_CREATED', order } as KernelEvent, { ...sim(lid, at), id: evtId('sim', 'company', lid, 'LOAD'), type: 'LOAD_PLANNED', load } as KernelEvent] });
    } else planned.push({ at, events: [creationEvent(made.id, made.plan, at)] });
  }
  planned.sort((a, b) => a.at - b.at);
  return { planned, lanes, clients };
}

// ---------- the run ----------
const DAY = (s: RunSettings, t: number) => Math.floor((t - s.start) / D);
const byTime = (a: KernelEvent, b: KernelEvent) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
/** How long a leg every carrier has turned down waits before it is asked again (#1471). */
export const ASK_AGAIN_MS = D;
/** Where a leg stands with its carriers, ranked as `nextToTender` ranks them (with the default weights rather than the
 *  page's). A round ends once every carrier has been asked; the next round starts again from the best. `next` is the
 *  best carrier not yet asked in this round; `rounds` is how many whole rounds have been asked. */
function legRound(load: LoadState, legSeq: number, cards: ReturnType<typeof scorecards>): { next: Ranked | undefined; rounds: number } {
  const ranked = rankLeg(load, legSeq, load.weightKg, load.volumeCbm, cards, DEFAULT_WEIGHTS);
  let asked = new Set<string>();
  let rounds = 0;
  for (const t of load.legs.find((x) => x.seq === legSeq)!.tenders) {
    asked.add(t.partyId);
    if (ranked.length && ranked.every((r) => asked.has(r.partyId))) {
      rounds++;
      asked = new Set();
    }
  }
  return { next: ranked.find((r) => !asked.has(r.partyId)), rounds };
}
const nextCarrier = (load: LoadState, legSeq: number, cards: ReturnType<typeof scorecards>) => legRound(load, legSeq, cards).next;

/** One whole run. Synchronous from start to end; see the header for what each way does. */
export function runCompany(s: RunSettings, watch?: RunWatch, opts: RunOpts = {}): RunResult {
  // module state, reset for this run alone
  applyReference(projectReference([]), true);
  applyLanes([], true);
  applySla([]);
  setFx({});

  const mods: Modules = { ...DEFAULT_MODULES, ...(opts.modules ?? {}) };
  const world: OutsideWorld = (opts.makeWorld ?? makeWorld)(s);
  const agents = s.decider.kind === 'agents-propose' || s.decider.kind === 'agents-alone';
  const log: KernelEvent[] = [];
  const ids = new Set<string>();
  const truth: Truth[] = [];
  const days: DayMark[] = [];
  const refusals: Refusal[] = [];
  const decisions: PersonDecision[] = [];
  let staging: StagingItem[] = [];
  const rehearsed = new Map<string, Rehearsal>();

  // the facts, worked out again after every write; shipments and exceptions only when something but the agents' own
  // bookkeeping was written, since nothing else changes them
  let now = s.start;
  let ships = new Map<string, ShipmentState>();
  let grown: ReturnType<typeof projectGrowing> | null = null; // the log only grows: delivered shipments are kept (#1543)
  let exceptions: ExceptionState[] = [];
  let shipsAt = -1;
  let shipsLen = -1;
  let facts: AgentFacts | null = null;
  const touch = (evs: KernelEvent[]) => {
    facts = null;
    if (evs.some((e) => !e.type.startsWith('AGENT_'))) shipsLen = -1;
  };
  const factsNow = (): AgentFacts => {
    if (shipsAt !== now || shipsLen !== log.length) {
      if (shipsLen === -1 || shipsAt !== now) {
        grown = projectGrowing(grown, log, now);
        ships = grown.ships;
        exceptions = deriveExceptions(ships, log, now);
      }
      shipsAt = now;
      shipsLen = log.length;
      facts = null;
    }
    return (facts ??= makeFacts({ events: log, shipments: ships, exceptions, staging: settledStaging(staging, log), incidents: [], workspace: 'sandbox' }));
  };
  const ctx = (role: Role = 'contributor'): GateCtx => ({ facts: factsNow(), role, me: PERSON, now, runner: 'page', rehearsed });
  // what the runner works out from the log, kept until the log or the time moves on: the log only grows, so its length and
  // the time say which state it is in (#1471). With `keep: false` each is worked out again whenever it is asked for
  const kept = <T>(f: () => T): (() => T) => {
    let at = -1;
    let len = -1;
    let v: T;
    return () => {
      if (opts.keep === false) return f();
      if (at !== now || len !== log.length) {
        v = f();
        at = now;
        len = log.length;
      }
      return v;
    };
  };
  const ordersNow = kept(() => projectOrders(log, factsNow().shipments as Map<string, ShipmentState>, now));
  const outreachNow = kept(() => projectOutreach(log));
  const auditNow = kept(() => projectAudit(log, factsNow().shipments as Map<string, ShipmentState>, ordersNow().loads, undefined, true));
  const bookingBase = kept((): BookingCtx => {
    if (opts.keep === false) return bookingCtxOf(log, now);
    // `bookingCtxOf`, from the pieces above
    const shipments = factsNow().shipments as Map<string, ShipmentState>;
    const ord = ordersNow();
    const audit = auditNow();
    return { events: log, loads: ord.loads, shipments, cards: scorecards(shipments.values(), ord.tenders), rateCards: audit.cards, evidence: audit.evidence, blocked: blockedCarriers(projectOnboarding(log, now), now), workspace: 'sandbox', role: 'contributor', me: 'system', now };
  });
  /** The Carrier desk's facts, as the page's `bookingCtx` gives them, for the stand-in person; the world's carriers answer
   *  their tenders themselves (`carrierAnswers`), so a booking writes no acceptance of its own (#1444). */
  const bookingCtx = (role: Role = 'contributor'): BookingCtx => ({ ...bookingBase(), role, me: PERSON, rehearsed: (d) => rehearsed.get(trialKey(d)), carrierAnswers: 'outside' });
  /** The twin's model of the company's own shipments, as the page fits it: none below twenty shipments. */
  const twinModel = () => {
    const own = [...factsNow().shipments.values()];
    return own.length < 20 ? null : fitSteps(own, now);
  };

  /** What the kernel's `put` does with one document, in a run: the gate, a stop, the role. Refused means not written. */
  const put = (evs: KernelEvent[], c: GateCtx, about: { duty?: DutyId | null; proposalId?: string | null } = {}): boolean => {
    if (!evs.length) return true;
    try {
      if (evs.some((e) => (e as { ws?: string }).ws === 'live')) throw new Error('A practice run writes nothing to the live workspace.');
      const byAgent = isAgentDoc(evs);
      if (byAgent) guardAgents(evs, mods, c);
      guardStopped(evs, () => bookOf(c.facts));
      const no = refused(c.role, { kind: 'batch', events: byAgent ? personsEvents(evs) : evs });
      if (no) throw new Error(`Refused by role: a ${c.role} may not write ${no.type}.`);
      if (evs.some((e) => isBookingEvent(e) || isNegotiationEvent(e))) {
        const b = { ...bookingCtx(c.role), now: c.now };
        guardBooking(evs, b);
        guardNegotiation(evs, b, (e) => e.type === 'AGENT_DECIDED' || e.type === 'AGENT_DONE');
      }
      guardAutopilot(evs, () => bookingCtx(c.role));
      guardShared(evs, () => log, c.now, 'sandbox');
      const fresh = evs.filter((e) => !ids.has(e.id));
      for (const e of fresh) {
        ids.add(e.id);
        log.push(e);
      }
      touch(fresh);
      return true;
    } catch (e) {
      refusals.push({ at: c.now, duty: about.duty ?? null, proposalId: about.proposalId ?? null, why: String((e as Error).message ?? e).slice(0, 600) });
      return false;
    }
  };

  /** Events from the simulator or the world, one document each, as the app stores them: one refused event never takes the
   *  others with it. The facts are worked out once for the lot, since none of these changes the agents' book. */
  const putEach = (evs: KernelEvent[], role: Role = 'contributor') => {
    if (!evs.length) return;
    const c = ctx(role);
    for (const e of evs) put([e], c);
  };

  // ---------- the start ----------
  putEach(sampleSeed({ workspace: 'sandbox', now: s.start, cards: new Map(), dieselWeeks: new Set(), has: (id) => ids.has(id) }).sort(byTime), 'admin');
  const book = companyBook(s);
  // the clients' rates, as the sandbox's sample button writes them, so that the company bills its clients each month
  const billAt = (key: string, at: number) => ({ id: evtId('sim', 'company', 'billing', key), aggregateId: '_billing', shipmentId: '_billing', occurredAt: at, recordedAt: at, source: 'sim' as const, actor: 'sim' });
  putEach(sampleClientRates(book.clients, s.start).map((rate) => ({ ...billAt(`rate:${rate.id}`, s.start), type: 'CLIENT_RATE_SET', rate }) as KernelEvent), 'admin');
  if (s.decider.kind === 'agents-propose' || s.decider.kind === 'agents-alone') {
    const given = s.decider.duties;
    const mode: AgentMode = s.decider.kind === 'agents-alone' ? 'alone' : 'propose';
    for (const duty of DUTY_IDS) {
      // a duty left out of the settings keeps the app's defaults; with none given, every duty takes the way's mode and
      // keeps its limits at zero
      const set = given ? given[duty] : { mode, limits: null };
      if (!set) continue;
      put([modeEvent(duty, set.mode, ctx('admin'))], ctx('admin'), { duty });
      if (set.limits) put([limitsEvent(duty, set.limits, ctx('admin'))], ctx('admin'), { duty });
    }
    const perDayInr = Object.values(given ?? {}).reduce((a, d) => a + (d?.mode === 'alone' ? (d.limits?.perDayInr ?? 0) : 0), 0);
    if (perDayInr > 0) put([{ id: evtId('manual', 'company', 'shared-limit'), aggregateId: '_agents', shipmentId: '_agents', occurredAt: s.start, recordedAt: s.start, source: 'manual', actor: PERSON, type: 'AGENT_SHARED_LIMIT_SET', perDayInr } as KernelEvent], ctx('admin'));
  }

  let next = 0;
  const waitingSince = new Map<string, number>(); // rules: when each raised item started waiting
  const settled = new Set<string>(); // items the person has decided, never raised again
  const reachedPerDay = new Map<number, number>();
  const end = s.start + s.days * D;
  const step = Math.max(0.25, s.stepH) * H;
  let lastDay = 0;

  // ---------- the base flow ----------
  const baseFlow = (from: number, to: number) => {
    const out: KernelEvent[] = [];
    while (next < book.planned.length && book.planned[next].at <= to) out.push(...book.planned[next++].events);
    putEach(out.sort(byTime));
    // weekly diesel prices, as the sandbox seeds them
    if (DAY(s, to) !== DAY(s, from) && DAY(s, to) % 7 === 0) putEach(sampleSeed({ workspace: 'sandbox', now: to, cards: new Map(), dieselWeeks: new Set(), has: (id) => ids.has(id) }).filter((e) => e.type === 'DIESEL_PRICE_SET'), 'admin');
    // the month's client invoices, drafted from the delivered shipments at the clients' rates and approved, as the billing
    // screen does it, the same in every way (base flow, not a decision the four ways are compared on)
    const month = (t: number) => new Date(t).getUTCFullYear() * 12 + new Date(t).getUTCMonth();
    if (month(to) !== month(from)) {
      const f0 = factsNow();
      const ships0 = f0.shipments as Map<string, ShipmentState>;
      const bill = projectBilling(log);
      const audit = matchInvoices(projectAudit(log, ships0, projectOrders(log, ships0, to).loads, undefined, true));
      const rows: BillRow[] = [...ships0.values()].map((sh) => {
        const legCost = (seq: number) => {
          const c = audit.contractFor(sh.id, seq);
          return c.source === 'none' ? null : c.expected.reduce((a, x) => a + conv(x.amount, x.ccy, 'INR'), 0);
        };
        const revenue = revenueFor(sh, bill.rates, legCost);
        return { s: sh, revenue, revenueInr: revenue && revenue.complete ? revenue.inr : null, costInr: null, marginInr: null, invoiceId: bill.billed.get(sh.id) };
      });
      const m = month(to) - 1;
      const [mFrom, mTo] = [Date.UTC(Math.floor(m / 12), m % 12, 1), Date.UTC(Math.floor((m + 1) / 12), (m + 1) % 12, 1)];
      const out: KernelEvent[] = [];
      for (const clientId of book.clients) {
        const key = `inv:${clientId}:${m}`;
        const inv = draftInvoice(rows, clientId, mFrom, mTo, 18, bill.invoices.filter((i) => i.clientId === clientId).length + 1, `CI${hash(`${s.seed}:${key}`).slice(0, 9).toUpperCase()}`);
        if (!inv) continue;
        out.push({ ...billAt(key, to), type: 'CLIENT_INVOICE_DRAFTED', invoice: inv } as KernelEvent, { ...billAt(`${key}:approved`, to), type: 'CLIENT_INVOICE_DECIDED', invoiceId: inv.id, decision: 'approved' } as KernelEvent);
      }
      putEach(out, 'admin');
    }
    // first tenders for loads just planned, and loads booked once every leg is accepted
    const f = factsNow();
    const ord = ordersNow();
    const cards = scorecards(f.shipments.values(), [...ord.tenders.values()]);
    const sends: KernelEvent[] = [];
    for (const load of ord.loads.values()) {
      if (!load.simulated || load.status === 'Booked' || load.status === 'Cancelled') continue;
      for (const leg of load.legs) {
        if (!leg.tenders.length) {
          const r = nextCarrier(load, leg.seq, cards);
          if (r) sends.push(tenderEvent(load, leg.seq, r, 'sim', 'sim', to));
          continue;
        }
        // a leg nobody took is asked again a day after the last answer, one carrier at a time: the next in this round, and
        // once every carrier has said no, the best again (#1471). The same in every way, so a load nobody took does not
        // wait for ever; a person who tenders again sooner is what the ways differ in
        if (leg.accepted || leg.live) continue;
        const last = leg.tenders[leg.tenders.length - 1];
        const r = nextCarrier(load, leg.seq, cards);
        if (r && (last.respondedAt ?? last.expiresAt) + ASK_AGAIN_MS <= to) sends.push(tenderEvent(load, leg.seq, r, 'sim', 'sim', to));
      }
      if (load.legs.every((l) => l.accepted) && !load.shipmentId) {
        const sid = `S${hash(`load:${load.id}`).slice(0, 9).toUpperCase()}`;
        const seed = Number.parseInt(hash(`seed:${load.id}`).slice(0, 8), 36) >>> 0;
        const start = Math.max(load.startAt, to + 2 * H);
        const { legs, refs } = bookLegs(load.laneId, start, load.legs.map((l) => l.accepted?.partyId ?? ''), seed, load.equipment.type);
        const order = ord.orders.get(load.orderIds[0]);
        const plan = { ref: load.ref, clientId: load.clientId, origin: legs[0].from, destination: legs[legs.length - 1].to, incoterm: order?.incoterm ?? 'DAP', refs: { ...refs, PO: order?.ref ?? '', Load: load.ref }, legs, weightKg: Math.round(load.weightKg), pieces: order?.lines.reduce((a, l) => a + l.qty, 0) ?? 1, sim: { seed, profile: load.laneId }, lines: (order?.lines ?? []).map((l) => ({ sku: l.sku, description: l.description, qty: l.qty, needBy: order!.requiredAt, site: order!.destination, po: order!.ref })) };
        sends.push({ ...sim(sid, to), id: evtId('sim', sid, 'CREATED'), type: 'SHIPMENT_CREATED', plan } as KernelEvent, { ...sim(load.id, to), id: evtId('sim', load.id, 'BOOKED'), type: 'LOAD_BOOKED', loadId: load.id, bookedShipmentId: sid } as KernelEvent);
      }
    }
    putEach(sends);
    // milestones that fell due, as the simulator writes them
    const due: KernelEvent[] = [];
    for (const sh of factsNow().shipments.values()) {
      if (!sh.plan.sim || (sh.actualDelivery && sh.podUploaded && to - sh.actualDelivery > 3 * D)) continue;
      const act = (seq: number, code: MilestoneCode) => sh.legs.find((l) => l.seq === seq)?.milestones.find((m) => m.code === code)?.act;
      due.push(...dueEvents(sh, ids, to), ...paperEvents(sh.id, sh.plan, act, sh.createdAt, to, (id) => ids.has(id)));
    }
    putEach(due.sort(byTime));
  };

  // ---------- the person ----------
  const reach = (items: Waiting[], t: number, act: (w: Waiting, d: PersonDecision) => void) => {
    const day = DAY(s, t);
    for (const w of [...items].sort((a, b) => a.since - b.since || (a.id < b.id ? -1 : 1))) {
      if ((reachedPerDay.get(day) ?? 0) >= s.approver.perDay) break;
      const d = world.decide(w, t);
      if (!d) continue;
      reachedPerDay.set(day, (reachedPerDay.get(day) ?? 0) + 1);
      decisions.push(d);
      settled.add(w.id);
      act(w, d);
    }
  };

  // ---------- work no duty covers, done by the person in every way but `nobody` ----------
  const chaseTo = (partyId: string) => `ops@${(PARTY[partyId]?.name ?? partyId).toLowerCase().replace(/[^a-z0-9]/g, '')}.example`;
  const sendChase = (chaseId: string) => {
    const c = outreachNow().chases.get(chaseId);
    if (!c || c.status !== 'drafted') return;
    const base = { aggregateId: c.shipmentId, shipmentId: c.shipmentId, occurredAt: now, recordedAt: now, source: 'manual' as const, actor: PERSON };
    put([{ ...base, id: evtId('manual', chaseId, 'OUTREACH_DECIDED'), type: 'OUTREACH_DECIDED', chaseId, decision: 'approved', to: chaseTo(c.partyId) } as KernelEvent, { ...base, id: evtId('manual', chaseId, 'OUTREACH_SENT'), type: 'OUTREACH_SENT', chaseId, via: 'simulated', alone: false, to: chaseTo(c.partyId) } as KernelEvent], ctx());
  };
  const dismissChase = (chaseId: string) => {
    const c = outreachNow().chases.get(chaseId);
    if (c?.status === 'drafted') put([{ aggregateId: c.shipmentId, shipmentId: c.shipmentId, occurredAt: now, recordedAt: now, source: 'manual', actor: PERSON, id: evtId('manual', chaseId, 'OUTREACH_DECIDED'), type: 'OUTREACH_DECIDED', chaseId, decision: 'dismissed' } as KernelEvent], ctx());
  };
  const retender = (loadId: string, legSeq: number) => {
    const f = factsNow();
    const ord = ordersNow();
    const load = ord.loads.get(loadId);
    const leg = load?.legs.find((l) => l.seq === legSeq);
    if (!load || !leg || leg.accepted || leg.live) return;
    const r = nextCarrier(load, legSeq, scorecards(f.shipments.values(), [...ord.tenders.values()]));
    if (r) put([tenderEvent(load, legSeq, r, PERSON, 'manual', now)], ctx());
  };
  /** Legs whose tender was turned down or went unanswered, with no other out: a person's item in `rules` and the agents. */
  const failedLegs = (): Waiting[] => {
    const ord = ordersNow();
    const out: Waiting[] = [];
    for (const load of ord.loads.values()) {
      if (load.status === 'Booked' || load.status === 'Cancelled') continue;
      for (const leg of load.legs) {
        if (leg.accepted || leg.live || !leg.tenders.length) continue;
        const lastT = leg.tenders[leg.tenders.length - 1];
        const id = `tender:${load.id}:${leg.seq}:${leg.tenders.length}`;
        if (settled.has(id)) continue;
        out.push({ id, kind: 'tender', targetId: lastT.id, since: lastT.respondedAt ?? lastT.expiresAt, moneyInr: Math.round(lastT.rateInr), action: 'retender' });
      }
    }
    return out;
  };
  const drafted = (): Waiting[] =>
    [...outreachNow().chases.values()].filter((c) => c.status === 'drafted' && !settled.has(`chase:${c.id}`)).map((c) => ({ id: `chase:${c.id}`, kind: 'other', targetId: c.id, since: c.draftedAt, moneyInr: 0, action: 'send' }));

  /** When an item the runner raised itself first waited: the step it was first seen. */
  const since = (id: string) => {
    if (!waitingSince.has(id)) waitingSince.set(id, now);
    return waitingSince.get(id)!;
  };
  /** The late-shipment chasing the app itself does, in every way where someone decides (#1519): the outreach rules
   *  (`chaseCandidates`, the Outreach screen's "Draft chases") raise a chase for each shipment gone quiet or with a late
   *  proof of delivery, and the person drafts and sends it as the screen lets them. It is a person's work on that screen,
   *  not one way's privilege, so the agents' ways get exactly what `rules` gets. */
  const ruleChases = (): { items: Waiting[]; act: (w: Waiting) => void } => {
    const f = factsNow();
    const known = new Set(outreachNow().chases.keys());
    const found = chaseCandidates(f.shipments.values(), now, known);
    const chases = new Map(found.map((c) => [c.id, c]));
    const items = found.filter((c) => !settled.has(`rule-chase:${c.id}`)).map((c): Waiting => ({ id: `rule-chase:${c.id}`, kind: 'other', targetId: c.id, since: since(`rule-chase:${c.id}`), moneyInr: 0, action: 'chase' }));
    const act = (w: Waiting) => {
      const c = chases.get(w.targetId);
      if (c && put([{ aggregateId: c.shipmentId, shipmentId: c.shipmentId, occurredAt: now, recordedAt: now, source: 'manual', actor: PERSON, id: evtId('manual', c.id, 'OUTREACH_DRAFTED'), type: 'OUTREACH_DRAFTED', chase: c } as KernelEvent], ctx())) sendChase(c.id);
    };
    return { items, act };
  };

  // ---------- the rules ----------
  const rulesStep = () => {
    const f = factsNow();
    const raised: Waiting[] = [];
    for (const x of f.exceptions) if (x.state === 'open' && !settled.has(`exc:${x.id}`)) raised.push({ id: `exc:${x.id}`, kind: 'exception', targetId: x.id, since: x.openedAt, moneyInr: 0, action: 'ack' });
    const rc = ruleChases();
    raised.push(...rc.items);
    const audit = matchInvoices(auditNow());
    for (const inv of audit.invoices)
      if ((inv.status === 'Clean' || inv.status === 'Review') && !settled.has(`inv:${inv.id}`)) raised.push({ id: `inv:${inv.id}`, kind: 'invoice', targetId: inv.id, since: inv.receivedAt, moneyInr: Math.round(toInr(inv.total, inv.ccy)), action: inv.status === 'Review' && inv.overbilled > 0 ? 'dispute' : 'approve' });
    for (const item of f.staging) if (item.status === 'pending' && !settled.has(`stg:${item.id}`) && toEvents(item, item.candidates, PERSON).length) raised.push({ id: `stg:${item.id}`, kind: 'notice', targetId: item.id, since: item.createdAt, moneyInr: null, action: 'post' });
    // customs papers before arrival, as the app's own readiness rule finds them (customsready.ts, the screen a person works
    // from): a request to whoever holds them, never to a client
    const docs = projectDocs(log);
    const papers = customsReadiness({ docs: docs.docs, decisions: docs.decisions, live: false, bills: projectBills(log), duty: dutyTable({ events: log, live: false }), ships: f.shipments.values(), now, asked: projectAsked(log), answers: answersIn(f.staging) });
    const asks = new Map<string, ChaseDraft>();
    for (const r of papers)
      for (const d of r.drafts) {
        if (d.holder.client) continue;
        const id = `paper:${d.id}`;
        asks.set(id, d);
        if (!settled.has(id)) raised.push({ id, kind: 'notice', targetId: `${d.shipmentId}:${d.holder.role}:${factsKey(d.holder.name)}`, since: since(id), moneyInr: 0, action: 'chase' });
      }
    raised.push(...failedLegs());
    const invs = new Map(audit.invoices.map((i) => [i.id, i]));
    reach(raised, now, (w, d) => {
      if (d.decision !== 'approve') return;
      const base = (agg: string, shipmentId = agg) => ({ aggregateId: agg, shipmentId, occurredAt: now, recordedAt: now, source: 'manual' as const, actor: PERSON });
      if (w.kind === 'exception') {
        const x = factsNow().exceptions.find((e) => e.id === w.targetId);
        if (x && x.state === 'open') put([{ ...base(x.id, x.shipmentId), id: evtId('manual', x.id, 'ACK', PERSON), type: 'EXC_ACK', exceptionId: x.id } as KernelEvent], ctx());
      } else if (w.id.startsWith('rule-chase:')) rc.act(w);
      else if (w.kind === 'invoice') {
        const inv = invs.get(w.targetId);
        if (!inv) return;
        if (w.action === 'approve') put([{ ...base(inv.id), id: evtId('manual', inv.id, 'APPROVE'), type: 'INVOICE_APPROVED', invoiceId: inv.id, amount: inv.total } as KernelEvent], ctx('admin'));
        else {
          const lines = inv.matches.filter((m) => m.variance > 0).map((m) => m.n);
          put([{ ...base(inv.id), id: evtId('manual', inv.id, 'DISPUTE', now), type: 'INVOICE_DISPUTED', invoiceId: inv.id, lines, amount: +inv.overbilled.toFixed(2), note: 'Lines the freight audit flagged against the contract.' } as KernelEvent], ctx());
        }
      } else if (w.kind === 'notice' && asks.has(w.id)) {
        const d = asks.get(w.id)!;
        put([{ ...base(d.shipmentId), id: evtId('manual', 'asked', d.id, now), ...askedEvent(d) } as KernelEvent], ctx());
      } else if (w.kind === 'notice') postItem(w.targetId);
      else if (w.kind === 'tender') {
        const [, loadId, seq] = w.id.split(':');
        retender(loadId, Number(seq));
      }
    });
  };
  /** A person posts an Intake item as read, as the Intake screen does. */
  const postItem = (itemId: string) => {
    const item = staging.find((x) => x.id === itemId);
    if (!item || item.status !== 'pending') return;
    // as `toEvents` writes them, on the run's clock rather than the real one
    const evs = [...toEvents(item, item.candidates, PERSON).filter((e) => e.type !== 'DOC_ATTACHED').map((e) => ({ ...e, recordedAt: now }) as KernelEvent), ...paperRows(item, { actor: PERSON, at: now }, (i) => `evt_${item.source}_${item.id}_p${i}`)];
    if (put(evs, ctx())) {
      staging = staging.map((x) => (x.id === itemId ? { ...x, status: 'posted', postedAt: now, postedBy: PERSON, postedEventIds: evs.map((e) => e.id) } : x));
      facts = null;
    }
  };

  // ---------- the agents ----------
  const agentsStep = () => {
    // rehearsals first, as `runAgents` does: none of the duties in code writes a move today, so this is usually empty
    const trials = trialsNow(mods, ctx());
    if (trials.length) {
      if (isStopped(bookOf(factsNow()), 'twin.rehearse')) trials.forEach((x) => rehearsed.delete(x.id));
      else {
        const real = trials.filter((x): x is { id: string; trial: Trial } => 'ships' in x.trial);
        for (const x of trials) if (!('ships' in x.trial)) rehearsed.set(x.id, x.trial);
        if (real.length) rehearseAll(twinModel(), real.map((x) => x.trial), now).forEach((r, i) => rehearsed.set(real[i].id, r));
      }
    }
    const evs = recordRun(mods, ctx());
    if (evs.length) put(evs, ctx(), { duty: (evs[0] as { duty?: DutyId }).duty ?? null });
    // one at a time, each checked against what the one before it used; a refused one is left for a person
    const tried = new Set<string>();
    for (;;) {
      const c = ctx();
      const p = aloneNow(mods, c).find((x) => !tried.has(x.id));
      if (!p) break;
      tried.add(p.id);
      let done: KernelEvent[];
      try {
        done = doneEvents(p.id, true, mods, c);
      } catch (e) {
        refusals.push({ at: now, duty: p.duty, proposalId: p.id, why: String((e as Error).message).slice(0, 600) });
        continue;
      }
      put(done, c, { duty: p.duty, proposalId: p.id });
    }
    runBookingAgent();
    // the person: proposals waiting for them, the Carrier desk's bookings, chases drafted
    const b = bookOf(factsNow());
    const waiting: Waiting[] = [...b.proposals.values()].filter((p) => p.status === 'waiting' && !p.shadow).map((p) => ({ id: p.id, kind: 'proposal', targetId: p.target.id, since: p.at, moneyInr: p.moneyInr, action: p.action, duty: p.duty }));
    const bookings: Waiting[] = [...projectBookings(log).proposals.values()].filter((p) => p.status === 'waiting' && !settled.has(p.id)).map((p) => ({ id: p.id, kind: 'proposal', targetId: p.loadId, since: p.at, moneyInr: p.totalInr, action: 'book' }));
    const rc = ruleChases();
    reach([...waiting, ...bookings, ...drafted(), ...rc.items], now, (w, d) => {
      if (w.id.startsWith('rule-chase:')) {
        if (d.decision === 'approve') rc.act(w);
      } else if (w.kind === 'proposal' && w.action === 'book' && !w.duty) decideBooking(w.id, d.decision === 'approve');
      else if (w.kind === 'proposal') {
        const p = bookOf(factsNow()).proposals.get(w.id);
        if (!p || p.status !== 'waiting') return;
        const role: Role = d.decision === 'approve' && needsAdmin(p.duty, p.action) ? 'admin' : 'contributor';
        const c = ctx(role);
        let evs: KernelEvent[];
        try {
          evs = decideEvents(p.id, d.decision === 'approve' ? 'approved' : 'refused', d.decision === 'approve' ? undefined : 'Refused by the stand-in person.', mods, c);
        } catch (e) {
          refusals.push({ at: now, duty: p.duty, proposalId: p.id, why: String((e as Error).message).slice(0, 600) });
          return;
        }
        if (put(evs, c, { duty: p.duty, proposalId: p.id }) && d.decision === 'approve') takeFurther(p);
      } else if (w.kind === 'other') (d.decision === 'approve' ? sendChase : dismissChase)(w.targetId);
    });
  };
  /** The Carrier desk, as the page's `runBookingAgent` runs it: the loads that need a carrier, soonest first; their bookings
   *  tried in the twin; then for each, its waiting proposal left as it is, a new proposal, and the booking made alone where
   *  nothing makes it wait. A load the desk cannot propose for is passed over and the reason kept, where the page would stop. */
  const runBookingAgent = () => {
    const c0 = bookingCtx();
    const due = dueLoads(c0.loads.values());
    if (!due.length) return;
    const model = twinModel();
    const trials = due.flatMap((l) => {
      const d = nextBooking(l, c0)?.draft;
      const trial = d && bookingTrial(l, d, c0.now);
      return trial ? [{ id: trial.key, trial }] : [];
    });
    if (trials.length) {
      if (isStopped(bookOf(factsNow()), 'twin.rehearse')) trials.forEach((x) => rehearsed.delete(x.id));
      else rehearseAll(model, trials.map((x) => x.trial), now).forEach((r, i) => rehearsed.set(trials[i].id, r));
    }
    for (const { id } of due) {
      let c = bookingCtx();
      const load = c.loads.get(id);
      const next = nextBooking(load, c);
      if (!load || !next) continue;
      const { draft: d, known } = next;
      const alone = !proposalWaits(d, projectBookings(c.events), c).length;
      if (known && !alone) continue;
      const evs: KernelEvent[] = [];
      let pid = known?.id;
      try {
        if (!pid) {
          const e = proposeBooking(d, c, model ? bookingArrival(load, d, model, [], c.now) : undefined);
          evs.push(e);
          pid = e.proposal.id;
          c = { ...c, events: [...c.events, e] };
        }
        if (alone) evs.push(...bookingEvents(pid, { alone: true }, c));
      } catch (e) {
        refusals.push({ at: now, duty: null, proposalId: pid ?? null, why: String((e as Error).message).slice(0, 600) });
        continue;
      }
      put(evs, ctx(), { proposalId: pid });
    }
  };
  /** The stand-in person decides a booking on the Carrier desk, as `decideBooking` does: the first choice on each leg, with
   *  the admin role where a leg is priced on a spot bid, which only an admin awards. */
  const decideBooking = (proposalId: string, approve: boolean) => {
    const p = projectBookings(log).proposals.get(proposalId);
    if (!p || p.status !== 'waiting') return;
    const role: Role = approve && p.legs.some((g) => g.options[0]?.price.kind === 'spot') ? 'admin' : 'contributor';
    let evs: KernelEvent[];
    try {
      const c = bookingCtx(role);
      evs = approve ? bookingEvents(proposalId, { alone: false }, c) : refuseBooking(proposalId, 'Refused by the stand-in person.', c);
    } catch (e) {
      refusals.push({ at: now, duty: null, proposalId, why: String((e as Error).message).slice(0, 600) });
      return;
    }
    put(evs, ctx(role), { proposalId });
  };
  /** What a person does after approving a proposal whose action writes nothing itself: a customs chase is asked. */
  const takeFurther = (p: BookedProposal) => {
    if ( p.duty !== 'customs.readiness' || p.action !== 'chase' || !DUTIES[p.duty]) return;
    const [shipmentId, role] = p.target.id.split(':');
    const gaps = Array.isArray(p.params?.gaps) ? p.params!.gaps.map(String) : [];
    const asked = { id: String(p.params?.message ?? p.id), forShipment: shipmentId, holder: { role: (role === 'carrier' || role === 'bill holder' ? role : 'supplier') as 'supplier' | 'carrier' | 'bill holder', name: null, client: false }, gaps, subject: String(p.params?.subject ?? p.title), body: String(p.params?.body ?? p.reason) };
    put([{ aggregateId: shipmentId, shipmentId, occurredAt: now, recordedAt: now, source: 'manual', actor: PERSON, id: evtId('manual', 'asked', asked.id, now), type: 'CUSTOMS_ASKED', asked } as KernelEvent], ctx());
  };

  // ---------- the clock ----------
  let stoppedAt: number | undefined;
  for (let from = s.start; from < end; from += step) {
    const to = Math.min(end, from + step);
    now = to;
    baseFlow(from, to);
    const said = world.step(log, from, to);
    putEach([...said.events].sort(byTime));
    if (said.staging.length) {
      staging = [...staging, ...said.staging.filter((x) => !staging.some((y) => y.id === x.id))];
      facts = null;
    }
    truth.push(...said.truth);
    if (s.decider.kind === 'rules') rulesStep();
    else if (agents) agentsStep();
    const day = DAY(s, to);
    if (day > lastDay || to >= end) {
      for (let d = lastDay + 1; d <= day; d++) days.push({ day: d, at: Math.min(end, s.start + d * D), upto: log.length, truthUpto: truth.length });
      lastDay = day;
      if (watch?.onDay?.(days[days.length - 1], s.days) === false) {
        stoppedAt = day;
        break;
      }
    }
  }
  return { settings: s, simulated: true, log, truth, days, refusals, decisions, staging: settledStaging(staging, log), ...(stoppedAt != null && stoppedAt < s.days ? { stoppedAt } : {}) };
}

/** For a worker (work/tasks.ts): settings in, plain data out, with the outside world of people.ts. */
export const runCompanyTask = (s: RunSettings): RunResult => runCompany(s);
