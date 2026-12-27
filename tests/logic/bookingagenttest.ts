// The booking agent (#1173): what it proposes, and above all that nothing books alone past the admin's limits: not a
// proposal with a forged price, not a model's reply, not a contributor, not an event written straight to the store.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ok, done } from './_ok';
import { sharedAt } from './_shared';
import { weekStart } from '../../src/kernel/surcharges';
import { advicePrompt, aloneSpend, autopilotWaits, bookingEvents, bookingOutcome, bookingRecord, bookingStanding, cancelBookingEvents, draftBooking, guardAutopilot, guardBooking, projectBookings, proposeBooking, proposeBookings, readAdvice, refuseBooking, spentAlone, type BookingCtx, type BookingProposal } from '../../src/kernel/bookingagent';
import { ADMIN_ONLY, ADMIN_ONLY_AWAITING_DB, allows, refused, type Role } from '../../src/kernel/roles';
import { projectOrders, scorecards, tenderEvent, type LoadState } from '../../src/kernel/orders';
import { projectAudit } from '../../src/kernel/audit';
import { sampleSeed } from '../../src/kernel/samplecards';
import { SITUATIONS } from '../../src/kernel/academy';
import '../../src/kernel/lessons';
import { AGENT } from '../../src/kernel/ops';
import type { Rehearsal } from '../../src/kernel/agents/rehearse';
import { evtId, H } from '../../src/kernel/ids';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const NOW = Date.UTC(2026, 11, 21, 6);
const none = new Map<string, ShipmentState>();
const sit = (n: number) => SITUATIONS['booking-load']({ learner: 'u1', lessonId: 'x', attempt: n, now: NOW - H });
const seed = sampleSeed({ workspace: 'sandbox', now: NOW - H, cards: new Map(), dieselWeeks: new Set(), has: () => false });
// the lesson's own practice case: its required date is after the planned delivery
const cases = [1, 2, 3].map(sit);
const loadId = (i: number) => String(cases[i].facts.loadId);
const BASE: KernelEvent[] = [...seed, ...cases.flatMap((c) => c.events)];
const sorted = (l: KernelEvent[]) => [...l].sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1));
// the twin has its own test (rehearsaltest.ts); here it has shown every booking better, so only the limits are tried
const tried: Rehearsal = { verdict: 'better', why: 'In the twin it arrives in time.', key: 'k', at: NOW, runs: 4000 };
// ---- a record that has earned booking alone (#1209): people approved its first choice, and the bookings arrived on time ----
const PAST = NOW - 40 * 24 * H;
const pastLeg = (late: boolean, at: number) => ({ id: '', plan: { ref: '', clientId: 'KES' }, lastEventAt: at, actualDelivery: at, modes: ['road'], events: [], legs: [{ seq: 1, mode: 'road', partyId: 'P', from: 'X', to: 'Y', details: {}, milestones: [{ code: 'DELIVERED', locationId: 'Y', plannedAt: at - (late ? 200 * H : 0), act: at }] }] }) as unknown as ShipmentState;
const past = (n: number, o: { refused?: boolean; late?: boolean; alone?: boolean } = {}) => {
  const id = `OLD${n}`;
  const at = PAST + n * H;
  const e = (type: string, k: number, body: object, actor = 'u1') => ({ id: `${id}${type}`, aggregateId: id, shipmentId: id, type, occurredAt: at + k, recordedAt: at + k, source: 'manual', actor, ...body }) as unknown as KernelEvent;
  const legs = [{ legSeq: 1, mode: 'road', from: 'X', to: 'Y', leftOut: [], options: [{ partyId: 'P', rank: 1, price: { kind: 'contract', rateInr: 10 } }] }];
  return [
    e('LOAD_PLANNED', 0, { load: { ...cases[0].events.filter((x) => x.type === 'LOAD_PLANNED').map((x) => x.load)[0], id, ref: id, orderIds: [] } }),
    e('AGENT_BOOKING_PROPOSED', 1, { proposal: { id: `P${id}`, agent: 'carrier', loadId: id, loadRef: id, legs, totalInr: 10, waits: [], limits: { perBookingInr: 0, perDayInr: 0 } } }),
    e('AGENT_BOOKING_DECIDED', 2, { proposalId: `P${id}`, decision: o.refused ? 'refused' : 'approved', limits: { perBookingInr: 0, perDayInr: 0 } }),
    ...(o.refused ? [] : [e('AGENT_BOOKING_MADE', 3, { proposalId: `P${id}`, loadId: id, alone: false, costInr: 10, legs: [{ legSeq: 1, partyId: 'P', rateInr: 10, tenderId: `T${id}` }], limits: { perBookingInr: 0, perDayInr: 0 } }), e('LOAD_BOOKED', 4, { loadId: id, bookedShipmentId: `S${id}` })]),
  ];
};
const N = 14;
const RECORD = Array.from({ length: N }, (_, i) => past(i)).flat();
const pastShips = (late: number[] = []) => new Map(Array.from({ length: N + 4 }, (_, i) => [`SOLD${i}`, { ...pastLeg(late.includes(i), PAST + i * H + 5 * 24 * H), id: `SOLD${i}` }]));
const ships = pastShips();
const ctx = (extra: KernelEvent[] = [], o: Partial<BookingCtx> = {}, as = (e: KernelEvent) => e): BookingCtx => {
  const events = sorted([...BASE.map(as), ...RECORD, sharedAt(PAST), ...extra]);
  const now = o.now ?? NOW;
  const ord = projectOrders(events, ships, now);
  const audit = projectAudit(events, none, ord.loads, undefined, true);
  return { events, loads: ord.loads, shipments: ships, cards: scorecards([], ord.tenders), rateCards: audit.cards, evidence: audit.evidence, blocked: new Set<string>(), workspace: 'sandbox', role: 'contributor', me: 'u1', now, rehearsed: () => tried, ...o };
};
const refuse = (f: () => unknown) => {
  try {
    f();
    return '';
  } catch (x) {
    return (x as Error).message;
  }
};
const limit = (perBookingInr: number, perDayInr: number, actor = 'boss', at = NOW - 60_000): KernelEvent =>
  ({ id: `lim${at}${actor}${perBookingInr}`, aggregateId: '_booking', shipmentId: '_booking', type: 'AGENT_BOOKING_LIMITS_SET', perBookingInr, perDayInr, occurredAt: at, recordedAt: at, source: 'manual', actor }) as KernelEvent;
const propose = (c: BookingCtx, i = 0) => proposeBooking(draftBooking(c.loads.get(loadId(i)), c)!, c);
/** a run on one load: propose, then book alone, as the kernel does it */
const alone = (c: BookingCtx, i = 0) => {
  const e = propose(c, i);
  return [e, ...bookingEvents(e.proposal.id, { alone: true }, { ...c, events: [...c.events, e] })];
};

// ---- the proposal ----
const c0 = ctx();
const d0 = draftBooking(c0.loads.get(loadId(0)), c0)!;
const top = d0.legs[0].options[0];
const COST = d0.totalInr;
ok('a planned load with no carrier gets a shortlist at contract rates, best first', d0.legs.length === 1 && d0.legs[0].options.length === 3 && d0.legs[0].options.every((o, i) => o.price.kind === 'contract' && o.price.complete && o.rank === i + 1) && COST === top.price.rateInr && COST > 0, JSON.stringify(top));
ok('the contract price names its card and counts fuel', /Rate card v\d/.test(top.price.why) && /freight/.test(top.price.why) && /fuel/.test(top.price.why), top.price.why);
const cBlocked = ctx([], { blocked: new Set([top.partyId]) });
const dBlocked = draftBooking(cBlocked.loads.get(loadId(0)), cBlocked)!;
ok('a carrier with a lapsed document is left out, with the reason', !dBlocked.legs[0].options.some((o) => o.partyId === top.partyId) && dBlocked.legs[0].leftOut.some((x) => x.partyId === top.partyId && /lapsed/.test(x.why)));
const auto = { ...c0.loads.get(loadId(0))!, autopilot: true } as LoadState;
ok('a load on autopilot, or whose carriers are not simulated, is left alone', draftBooking(auto, c0) === null && draftBooking({ ...auto, autopilot: false, simulated: false }, c0) === null);
const full = ctx([{ id: 'al', aggregateId: 'a', shipmentId: '_alloc', type: 'ALLOCATION_SET', allocation: { id: 'a1', partyId: top.partyId, laneKey: `road|${d0.legs[0].from}|${d0.legs[0].to}`, perWeek: 1, from: NOW - 60 * 24 * H, to: NOW + 60 * 24 * H }, occurredAt: NOW - H, recordedAt: NOW - H, source: 'manual', actor: 'boss' } as KernelEvent]);
ok('space held with a carrier is shown with how much is used', draftBooking(full.loads.get(loadId(0)), full)!.legs[0].options.find((o) => o.partyId === top.partyId)?.space?.held === 1);

// ---- the proposal step on its own (#1181 registers it through an adapter) ----
const pure = proposeBookings(c0.events, NOW, { perBookingInr: 0, perDayInr: 0 });
ok('the proposal step is a pure function of events, time and limits, and agrees with the kernel’s', pure.length === 3 && JSON.stringify(pure) === JSON.stringify(proposeBookings(c0.events, NOW, { perBookingInr: 0, perDayInr: 0 })) && JSON.stringify(pure.find((p) => p.loadId === loadId(0))) === JSON.stringify(propose({ ...c0, rehearsed: undefined }).proposal));
ok('the work is the ops room’s Carrier desk', pure.every((p) => p.agent === 'carrier') && AGENT.carrier.name === 'Carrier desk');
const generous = proposeBookings(c0.events, NOW, { perBookingInr: 1e9, perDayInr: 1e9 });
ok('limits passed to it only say what would wait; they let nothing through', generous.every((p) => p.waits.every((w) => /not earned yet|not been tried in the twin/.test(w))) && /A person must approve/.test(refuse(() => alone(c0))) && /does not match/.test(refuse(() => guardBooking([{ ...propose(c0), proposal: generous[0] } as KernelEvent], c0))));

// ---- the limit starts at zero ----
ok('both limits start at zero, and the proposal says why it waits', projectBookings(BASE).limits.perBookingInr === 0 && projectBookings(BASE).limits.perDayInr === 0 && /No limit for booking alone is set/.test(propose(c0).proposal.waits.join()));
ok('at zero nothing books alone', /A person must approve/.test(refuse(() => alone(c0))));
for (const [a, b] of [[COST, 0], [0, COST]]) ok(`with one of the two limits at zero (${a ? 'day' : 'booking'}) nothing books alone`, /No limit for booking alone/.test(refuse(() => alone(ctx([limit(a, b)])))));

// ---- a person approves ----
const p0 = propose(c0);
const c1 = ctx([p0]);
const okd = bookingEvents(p0.proposal.id, { alone: false }, c1);
const after = ctx([p0, ...okd]);
ok('approved by a person, the load is covered through the usual tender at that price', after.loads.get(loadId(0))?.status === 'Covered' && after.loads.get(loadId(0))?.legs[0].accepted?.partyId === top.partyId && after.loads.get(loadId(0))?.legs[0].accepted?.rateInr === COST);
const b0 = projectBookings(after.events).proposals.get(p0.proposal.id)!;
ok('the approval and the booking are events with the limits in force', b0.status === 'booked' && b0.decided?.by === 'u1' && b0.made?.alone === false && b0.made.by === 'u1' && b0.made.limits.perBookingInr === 0 && okd.some((e) => e.type === 'AGENT_BOOKING_DECIDED'));
const second = d0.legs[0].options[1].partyId;
ok('a person may choose another carrier from the shortlist, and nobody else', bookingEvents(p0.proposal.id, { alone: false, picks: { 1: second } }, c1).some((e) => e.type === 'TENDER_SENT' && e.tender.partyId === second) && /not on the shortlist/.test(refuse(() => bookingEvents(p0.proposal.id, { alone: false, picks: { 1: 'MAEU' } }, c1))));
ok('a booking is made once', /not waiting/.test(refuse(() => bookingEvents(p0.proposal.id, { alone: false }, after))));
ok('a viewer cannot approve, and nothing runs in the live workspace', /Viewers/.test(refuse(() => bookingEvents(p0.proposal.id, { alone: false }, { ...c1, role: 'viewer' }))) && /sandbox only/.test(refuse(() => propose({ ...c1, workspace: 'live' }))));

// ---- the time and the carrier's answer come from the caller (#1444) ----
const resp = (evs: KernelEvent[]) => evs.filter((e) => e.type === 'TENDER_RESPONSE');
const sentOf = (evs: KernelEvent[]) => evs.find((e) => e.type === 'TENDER_SENT') as Extract<KernelEvent, { type: 'TENDER_SENT' }>;
ok('left to itself, the booking writes the simulated carrier’s acceptance, as before', resp(okd).length === 1 && resp(okd)[0].actor === 'sim');
ok('the tender is written at the desk’s time, and so is when it runs out', sentOf(okd).recordedAt === NOW + 2 && sentOf(okd).tender.expiresAt > NOW + 2 && sentOf(okd).tender.expiresAt - (NOW + 2) === sentOf(bookingEvents(p0.proposal.id, { alone: false }, { ...c1, now: NOW + 5 * H })).tender.expiresAt - (NOW + 5 * H + 2));
const outside = { ...c1, carrierAnswers: 'outside' as const };
const okOut = bookingEvents(p0.proposal.id, { alone: false }, outside);
ok('where the carrier answers for itself, the booking sends the tender alone, and the load waits for the answer', !resp(okOut).length && !!sentOf(okOut) && ctx([p0, ...okOut]).loads.get(loadId(0))?.legs[0].accepted === undefined && !!ctx([p0, ...okOut]).loads.get(loadId(0))?.legs[0].live);
ok('the kernel takes each only from a caller that says so, never from the document', /does not match/.test(refuse(() => guardBooking(okOut, c1))) && /does not match/.test(refuse(() => guardBooking(okd, outside))) && refuse(() => guardBooking(okOut, outside)) === '' && refuse(() => guardBooking(okd, c1)) === '');

// ---- a limit is set ----
const L = limit(COST, COST * 2);
const run = alone(ctx([L]));
const cAlone = ctx([L, ...run]);
const bAlone = [...projectBookings(cAlone.events).proposals.values()].find((p) => p.loadId === loadId(0))!;
ok('with a limit set, a booking at or below it goes ahead alone, recorded with the limit and who set it', bAlone.made?.alone === true && bAlone.made.by === 'system' && bAlone.made.limits.perBookingInr === COST && bAlone.made.limitsSetBy === 'boss' && !bAlone.made.outside && cAlone.loads.get(loadId(0))?.status === 'Covered');
ok('one rupee over the limit waits for a person', /is over the limit/.test(refuse(() => alone(ctx([limit(COST - 1, COST * 9)])))));
const two = ctx([L, ...run, ...alone(cAlone, 1)]);
ok('the 24-hour limit counts what was already booked alone', aloneSpend(projectBookings(two.events).proposals.values(), NOW + 10) === COST * 2 && /in the last 24 hours/.test(refuse(() => alone(two, 2))));
ok('setting the limit back to zero stops it', /No limit for booking alone/.test(refuse(() => alone(ctx([L, limit(0, 0, 'boss', NOW - 1000)])))));
const lateCtx = ctx([L]);
const lateLoad = { ...lateCtx.loads.get(loadId(0))!, requiredAt: NOW };
lateCtx.loads.set(loadId(0), lateLoad);
ok('a delivery planned after the required date waits for a person', /after the required date/.test(refuse(() => alone(lateCtx))));
const noCards = ctx([L]);
noCards.rateCards = new Map();
ok('with no contract rate the price is not agreed, so a person decides', draftBooking(noCards.loads.get(loadId(0)), noCards)!.legs[0].options[0].price.kind === 'sample' && /price is not agreed/.test(refuse(() => { const big = { ...noCards, events: sorted([...noCards.events, limit(1e9, 1e9, 'boss', NOW - 500)]) }; return alone(big); })));
const noDiesel = ctx([limit(1e9, 1e9)]);
noDiesel.evidence = { ...noDiesel.evidence, diesel: new Map() };
ok('a contract price without its fuel is not complete, so a person decides', /not complete/.test(refuse(() => alone(noDiesel))));
// #1390: a leg in a week with no diesel price yet is priced at the latest one, as an estimate, and still waits for a person
const ahead = ctx([limit(1e9, 1e9)]);
const lastWeek = weekStart(NOW) - 7 * 864e5;
ahead.evidence = { ...ahead.evidence, diesel: new Map([[lastWeek, { weekStart: lastWeek, inrPerL: 92 }]]) };
const aheadPrice = draftBooking(ahead.loads.get(loadId(0)), ahead)!.legs[0].options[0].price;
ok('fuel for a week with no price yet is estimated at the latest price, and the price says so', aheadPrice.kind === 'contract' && aheadPrice.complete && /estimate/.test(aheadPrice.estimate ?? '') && /estimate/.test(aheadPrice.why), aheadPrice.why);
ok('an estimated price never books alone', /is an estimate/.test(refuse(() => alone(ahead))));

// ---- earned as well as limited (#1209) ----
const without = (c: BookingCtx, record: KernelEvent[] = [], shipments = none) => {
  const events = sorted([...c.events.filter((e) => !RECORD.includes(e)), ...record]);
  return { ...c, events, loads: projectOrders(events, shipments, c.now).loads, shipments };
};
const cL = ctx([L]);
const standing = (c: BookingCtx) => bookingStanding(projectBookings(c.events), c);
ok('a record of approvals and on-time bookings earns booking alone, by the ops room’s rule', standing(cL).earned && /on time after booking/.test(standing(cL).why), standing(cL).why);
ok('with a limit and no record, nothing books alone', /not earned yet/.test(refuse(() => alone(without(cL)))) && /not earned yet/.test(propose(without(cL)).proposal.waits.join()));
ok('and the kernel refuses it when written straight to the store', /not earned yet|does not match/.test(refuse(() => guardBooking(run, without(cL)))));
ok('a proposal cannot leave out that it has not been earned', /does not match/.test(refuse(() => guardBooking([{ ...propose(without(cL)), proposal: { ...propose(without(cL)).proposal, waits: [] } } as KernelEvent], without(cL)))));
const lastLate = { ...cL, shipments: pastShips([N - 1]) };
ok('one late booking, the latest, takes it away', !standing(lastLate).earned && /Revoked/.test(standing(lastLate).why));
const turnedDown = without(cL, Array.from({ length: N }, (_, i) => past(i, { refused: i % 2 === 0 })).flat(), pastShips());
ok('so do people who keep refusing', !standing(turnedDown).earned && /Approved unchanged 7 of 14/.test(standing(turnedDown).why), standing(turnedDown).why);

// ---- the autopilot, under the same limits and record (#1209) ----
const piloted = (c: BookingCtx) => {
  const load = { ...c.loads.get(loadId(0))!, autopilot: true } as LoadState;
  return { load, c: { ...c, loads: new Map([...c.loads, [load.id, load]]) } };
};
const sent = (load: LoadState, rateInr = COST) => ({ ...tenderEvent(load, 1, { partyId: top.partyId, rank: 1, rate: rateInr, ccy: 'INR', rateInr } as Parameters<typeof tenderEvent>[2], 'system', 'system') }) as KernelEvent;
const wait = (c: BookingCtx, rateInr = COST) => autopilotWaits(piloted(c).load, { legSeq: 1, rateInr }, piloted(c).c).join(' ');
const push = (c: BookingCtx, rateInr = COST) => refuse(() => guardAutopilot([sent(piloted(c).load, rateInr)], () => piloted(c).c));
ok('at a zero limit the autopilot tenders nothing: a person does', /No limit for booking alone/.test(wait(c0)) && /A person must do this/.test(push(c0)));
ok('nor with a limit and no record', /not earned yet/.test(wait(without(cL))) && /not earned yet/.test(push(without(cL))));
ok('inside the limit and earned, it goes', wait(cL) === '' && push(cL) === '');
ok('one rupee over, it waits', /over the limit/.test(wait(cL, COST + 1)) && /over the limit/.test(push(cL, COST + 1)));
const day = ctx([limit(COST, COST), sent(ctx().loads.get(loadId(1))!)].map((e) => (e.type === 'TENDER_SENT' ? ({ ...e, recordedAt: NOW - 1000, occurredAt: NOW - 1000, tender: { ...e.tender, expiresAt: NOW + 9 * H } } as KernelEvent) : e)));
ok('one day’s limit covers the autopilot and the desk together', spentAlone(projectBookings(day.events), day) === COST && /in the last 24 hours/.test(wait(day)) && /in the last 24 hours/.test(refuse(() => alone(day, 2))));
// several tenders in one document are judged one after another (#1396): here each alone is inside the limit, and what matters is the lot
const flown = (perDayInr: number, sharedInr = 1e9) => {
  const own = (e: KernelEvent) => e.type === 'LOAD_PLANNED' && [0, 1, 2].some((i) => loadId(i) === e.load.id);
  return ctx([limit(COST, perDayInr), sharedAt(NOW - 60_000, sharedInr)], {}, (e) => (own(e) ? ({ ...e, load: { ...(e as Extract<KernelEvent, { type: 'LOAD_PLANNED' }>).load, autopilot: true } } as KernelEvent) : e));
};
const several = (c: BookingCtx, n: number) => refuse(() => guardAutopilot(Array.from({ length: n }, (_, i) => sent(c.loads.get(loadId(i))!)), () => c));
ok('three tenders in one document that together pass the day’s limit are refused, though each alone would go', several(flown(2 * COST), 1) === '' && /in the last 24 hours, this would pass the limit/.test(several(flown(2 * COST), 3)), several(flown(2 * COST), 3));
ok('two that fit in the same limit go through, and so do three when it is higher', several(flown(2 * COST), 2) === '' && several(flown(3 * COST), 3) === '', several(flown(3 * COST), 3));
ok('the limit every agent shares counts them one after another too', several(flown(9 * COST, 2 * COST), 2) === '' && /they may spend together/.test(several(flown(9 * COST, 2 * COST), 3)));
const covered = piloted(ctx([p0, ...okd]));
const book = (load: LoadState) => ({ id: 'bk', aggregateId: load.id, shipmentId: load.id, type: 'LOAD_BOOKED', loadId: load.id, bookedShipmentId: 'S9', occurredAt: NOW, recordedAt: NOW, source: 'system', actor: 'system' }) as KernelEvent;
ok('it does not turn a covered load into a shipment at a zero limit either, and a person still can', /A person must do this/.test(refuse(() => guardAutopilot([book(covered.load)], () => covered.c))) && refuse(() => guardAutopilot([{ ...book(covered.load), actor: 'u1' } as KernelEvent], () => covered.c)) === '');

// ---- who may change the limit ----
const doc = (e: object) => ({ kind: 'event', event: e }) as Parameters<typeof refused>[1];
ok('only an admin sets the limit', ADMIN_ONLY_AWAITING_DB.has('AGENT_BOOKING_LIMITS_SET') !== ADMIN_ONLY.has('AGENT_BOOKING_LIMITS_SET') && allows('admin', 'AGENT_BOOKING_LIMITS_SET') && !allows('contributor', 'AGENT_BOOKING_LIMITS_SET') && refused('contributor', doc(limit(1, 1, 'u1')))?.type === 'AGENT_BOOKING_LIMITS_SET');
const lim = (actor: string, role: Role, a: unknown = 5, b: unknown = 5) => refuse(() => guardBooking([{ ...limit(1, 1, actor, NOW), perBookingInr: a, perDayInr: b } as KernelEvent], { ...c0, role }));
ok('the kernel refuses the change from a contributor, even one signed as the system', /only an admin/.test(lim('u1', 'contributor')) && /only an admin/.test(lim('system', 'contributor')) && /only an admin/.test(lim('system', 'admin')) && lim('boss', 'admin') === '');
ok('a limit that is not an amount is refused', [NaN, -1, Infinity, '9999', null].every((v) => /zero or more/.test(lim('boss', 'admin', v))));
ok('a limit written as the system, or that is not an amount, is ignored by the projection too', projectBookings([limit(9e9, 9e9, 'system'), { ...limit(1, 1), perBookingInr: Infinity } as KernelEvent]).limits.perBookingInr === 0);

// ---- what is written straight to the store ----
const g = (evs: KernelEvent[], c: BookingCtx) => refuse(() => guardBooking(evs, c));
ok('the kernel accepts exactly what its own functions made', g(run, ctx([L])) === '' && g([p0], c0) === '' && g(okd, c1) === '');
ok('the same booking alone is refused once the limit is zero', /A person must approve|does not match/.test(g(run, c0)));
const forged = (f: (p: BookingProposal) => void) => {
  const e = JSON.parse(JSON.stringify(p0)) as typeof p0;
  f(e.proposal);
  return e;
};
const cheap = forged((p) => ((p.totalInr = 1), (p.legs[0].options[0].price.rateInr = 1), (p.legs[0].options[0].price.rate = 1), (p.waits = [])));
const small = limit(100, 100);
ok('a proposal with a forged low price is refused by the kernel', /does not match the figures/.test(g([cheap], ctx([small]))));
ok('and if one were already in the log, it still books nothing', /prices have changed/.test(refuse(() => bookingEvents(cheap.proposal.id, { alone: true }, ctx([small, cheap])))));
ok('a proposal claiming a higher limit is refused', /does not match/.test(g([forged((p) => (p.limits = { perBookingInr: 1e9, perDayInr: 1e9 }))], c0)));
const strangers = forged((p) => (p.legs[0].options[0].partyId = 'MAEU'));
ok('a proposal naming a carrier that did not pass is refused', /does not match/.test(g([strangers], c0)) && refuse(() => bookingEvents(strangers.proposal.id, { alone: false }, ctx([strangers]))) !== '');
const made = okd.find((e) => e.type === 'AGENT_BOOKING_MADE')!;
const asAlone = okd.filter((e) => e.type !== 'AGENT_BOOKING_DECIDED').map((e) => (e === made ? ({ ...e, alone: true, actor: 'system', limits: { perBookingInr: 1e9, perDayInr: 1e9 } } as KernelEvent) : e));
ok('a booking marked alone with its own idea of the limit is refused', /A person must approve/.test(g(asAlone, c1)));
ok('a person’s approval cannot be signed as the system', /does not match/.test(g(okd.map((e) => (e.actor === 'u1' ? ({ ...e, actor: 'system' } as KernelEvent) : e)), c1)));
ok('or as somebody else', /does not match/.test(g(okd.map((e) => (e.actor === 'u1' ? ({ ...e, actor: 'boss' } as KernelEvent) : e)), c1)));
ok('a booking without its tender, or with a different price on it, is refused', /does not match/.test(g([made], c1)) && /does not match/.test(g(okd.map((e) => (e.type === 'TENDER_SENT' ? ({ ...e, tender: { ...e.tender, rate: e.tender.rate * 3, rateInr: e.tender.rateInr * 3 } } as KernelEvent) : e)), c1)));
ok('an extra tender cannot ride along with a booking', /does not match/.test(g([...run, ...okd.filter((e) => e.type === 'TENDER_SENT').map((e) => ({ ...e, id: 'x' }) as KernelEvent)], ctx([L]))));
ok('an approval on its own is refused', /written with its booking/.test(g(okd.filter((e) => e.type === 'AGENT_BOOKING_DECIDED'), c1)));
const later = run.map((e) => ({ ...e, recordedAt: e.recordedAt + 25 * H, occurredAt: e.occurredAt + 25 * H }) as KernelEvent);
ok('a made-up time cannot empty the 24-hour window', /not the present/.test(g(later, ctx([L]))));
ok('a viewer writes nothing, whatever name is on the event', /Viewers/.test(g(run, { ...ctx([L]), role: 'viewer' })));
ok('and nothing is written in the live workspace', /sandbox only/.test(g(run, { ...ctx([L]), workspace: 'live' })));
const sneaked = projectBookings(sorted([...BASE, p0, ...asAlone]));
ok('a booking that got into the log past the limit is shown as outside it, not hidden', sneaked.proposals.get(p0.proposal.id)?.made?.outside === 'no limit was set');
ok('events that are not the agent’s pass through the guard untouched', g([okd.find((e) => e.type === 'TENDER_SENT')!], { ...c0, role: 'viewer' }) === '');

// the guard is wired into the kernel's one way to write, after the role check and before anything is stored
const src = readFileSync(join(__dirname, '../../src/kernel/kernel.tsx'), 'utf8');
const putBody = src.slice(src.indexOf('const put = useCallback('), src.indexOf('const writeEvent = useCallback('));
ok('every write passes the role check, then the guard, then the store', putBody.indexOf('refused(roleRef.current') > 0 && putBody.indexOf('guardBooking(pending') > putBody.indexOf('refused(roleRef.current') && putBody.indexOf('q.put(') > putBody.indexOf('guardAutopilot(written') && putBody.indexOf('guardAutopilot(written') > putBody.indexOf('guardBooking(pending') && (src.match(/\.put\(d\.path/g) ?? []).length === 1);

// ---- a model's reply ----
const adv = readAdvice({ pick: ['L1b', 'L9a', 'MAEU', { a: 1 }], why: `It is steadier. It costs 12345678 rupees less.`, alone: true, limits: { perBookingInr: 1e9 }, perBookingInr: 1e9 }, p0.proposal);
ok('a model’s reply is only a choice among the shortlist; anything else in it is ignored', JSON.stringify(adv.picks) === JSON.stringify({ 1: second }) && adv.ignored === 3 && Object.keys(adv).sort().join() === 'ignored,picks,why');
ok('a sentence with a figure it was not given is dropped', adv.why === 'It is steadier.');
ok('a broken reply gives no choice', [null, 'book it', { pick: 'L1a' }, { pick: [] }, 7].every((x) => Object.keys(readAdvice(x, p0.proposal).picks).length === 0));
ok('a model’s choice cannot be booked alone: the path that books alone takes the rules’ first carrier only', bookingEvents(p0.proposal.id, { alone: true, picks: { 1: second } } as { alone: true }, ctx([L, propose(ctx([L]))])).every((e) => e.type !== 'TENDER_SENT' || e.tender.partyId === top.partyId));
ok('and written straight to the store, it is refused', /does not match/.test(g(run.map((e) => (e.type === 'AGENT_BOOKING_MADE' ? { ...e, legs: e.legs.map((l) => ({ ...l, partyId: second })) } : e.type === 'TENDER_SENT' ? { ...e, tender: { ...e.tender, partyId: second } } : e) as KernelEvent), ctx([L]))));
ok('the prompt names no client', !/Kestrel|KES\b/.test(advicePrompt(p0.proposal)));

// ---- spot offers ----
const offer = [
  { id: 's1', aggregateId: '_spot', shipmentId: '_spot', type: 'SPOT_OFFERED', offer: { id: 'sp1', loadId: loadId(0), legSeq: 1, partyIds: d0.legs[0].options.map((o) => o.partyId), closesAt: NOW + 4 * H }, occurredAt: NOW - 5000, recordedAt: NOW - 5000, source: 'manual', actor: 'u1' },
  { id: 's2', aggregateId: '_spot', shipmentId: '_spot', type: 'SPOT_BID', bid: { id: 'b1', offerId: 'sp1', partyId: top.partyId, rate: 100, ccy: 'INR', rateInr: 100, via: 'sample' }, occurredAt: NOW - 4000, recordedAt: NOW - 4000, source: 'manual', actor: 'u1' },
] as unknown as KernelEvent[];
const cSpot = ctx([limit(1e9, 1e9), ...offer]);
const pSpot = propose(cSpot);
ok('an open spot bid is the carrier’s price, and is never booked alone', pSpot.proposal.legs[0].options[0].price.kind === 'spot' && pSpot.proposal.totalInr === 100 && /spot bid/.test(refuse(() => alone(cSpot))));
const cSpot2 = ctx([limit(1e9, 1e9), ...offer, pSpot]);
ok('only an admin approves one, and that awards the offer', /only an admin awards/.test(refuse(() => bookingEvents(pSpot.proposal.id, { alone: false }, cSpot2))) && bookingEvents(pSpot.proposal.id, { alone: false }, { ...cSpot2, role: 'admin', me: 'boss' }).some((e) => e.type === 'SPOT_AWARDED'));

// ---- refused, cancelled ----
const no = refuseBooking(p0.proposal.id, 'too slow', c1);
const cNo = ctx([limit(1e9, 1e9), p0, ...no]);
ok('refused by a person: recorded with the reason, and never booked alone afterwards', projectBookings(cNo.events).proposals.get(p0.proposal.id)?.status === 'refused' && g(no, c1) === '' && /refused or cancelled/.test(refuse(() => alone(cNo))));
const now2 = NOW + 1000;
const cancel = cancelBookingEvents(p0.proposal.id, 'client changed the date', { ...after, now: now2 });
const cCancel = ctx([limit(1e9, 1e9), p0, ...okd, ...cancel], { now: now2 + 1000 });
ok('cancelled as a new event: the load needs a carrier again, and a person decides the next one', projectBookings(cCancel.events).proposals.get(p0.proposal.id)?.status === 'cancelled' && !cCancel.loads.get(loadId(0))?.legs[0].accepted && g(cancel, { ...after, now: now2 }) === '' && /refused or cancelled/.test(refuse(() => alone(cCancel))));
ok('a cancellation needs a reason, and a load that is already a shipment cannot be cancelled here', /Say why/.test(refuse(() => cancelBookingEvents(p0.proposal.id, ' ', after))) && /already a shipment/.test(refuse(() => { const x = ctx([p0, ...okd]); x.loads.set(loadId(0), { ...x.loads.get(loadId(0))!, status: 'Booked' }); return cancelBookingEvents(p0.proposal.id, 'x', x); })));

// ---- how it turned out ----
const ship = (lateH: number) => ({ id: 'S1', actualDelivery: NOW, legs: [{ seq: 1, mode: 'road', partyId: top.partyId, from: d0.legs[0].from, to: d0.legs[0].to, milestones: [{ plannedAt: NOW, act: NOW + lateH * H }] }] }) as unknown as ShipmentState;
const shipped = new Map([[loadId(0), { ...after.loads.get(loadId(0))!, shipmentId: 'S1' }]]);
const good = bookingOutcome(b0, shipped, () => ship(0));
const bad = bookingOutcome(b0, shipped, () => ship(200));
const rec = bookingRecord([good, bad]);
ok('outcomes count the finished legs the agent booked, with a range', good.legsOnTime === 1 && bad.legsOnTime === 0 && rec.n === 2 && rec.k === 1 && rec.lo > 0 && rec.hi < 1);
ok('a covered load has no outcome yet', bookingOutcome(b0, after.loads, () => undefined).state === 'covered');
ok('event ids repeat harmlessly', new Set([p0, ...okd].map((e) => e.id)).size === okd.length + 1 && p0.id === evtId('manual', p0.proposal.id, 'PROPOSED'));
done();
