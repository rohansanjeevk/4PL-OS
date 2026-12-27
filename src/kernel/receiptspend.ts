// Receipts for the two places where an agent can commit a cost to a carrier (#1451): a Carrier desk booking and an ops room move.
// The format, the proof and the rule on what a client may see are receipt.ts's; `tools/verify-receipt.mjs` checks these too.
//
//   as it stood  the limits, the record that earns acting alone, the 24 hours before and the Checker's reading are worked out again
//                from the log as it was just before the step, by the gates' own functions (bookingagent.ts, ops.ts). Nothing here
//                decides anything, and neither gate is changed by it
//   allowed      each limit, what the step came to against it, and whether the limits or a person let it through. The ops room's
//                ceiling for a day (#1395) counts the moves ordered with this one, and so does the limit all agents share (#1459)
//   client       a booking's copy leaves out what every carrier charges and their names, and a move's leaves out the other moves
import type { KernelEvent, ShipmentState } from './types';
import { isSeal } from './chain';
import { LOC, PARTY } from './ref';
import { H } from './ids';
import { AGENT, actsAlone, projectLimits, projectPlans, spentAlone as roomSpent, type Plan } from './ops';
import { LEVER } from './mitigate';
import { acceptance, decidedMoves } from './overrides';
import { projectReviews, reviewPlan } from './review';
import { projectBars, standings } from './autonomy';
import { checkBooking, checkMoves, type Fault } from './checker';
import { bookingOutcome, bookingStanding, booksAlone, PRICE_LABEL, projectBookings, spentAlone as deskSpent } from './bookingagent';
import { projectOrders } from './orders';
import { project } from './projector';
import { shipSla } from './sla';
import { EXISTING } from './agents/registry';
import { isStopped, projectAgents } from './agents/book';
import { clientCopy, collect, finish, histories, LATEST, namesBut, sharedLine, type Part, type Receipt } from './receipt';
import { sharedWaits } from './sharedlimit';

const DAY = 24 * H;
export interface SpendInput {
  events: KernelEvent[];
  shipments: ReadonlyMap<string, ShipmentState>;
  archived?: ReadonlyMap<string, ShipmentState>;
  workspace: 'live' | 'sandbox';
  nameOf: (id: string) => string;
  now: number;
}
export interface SpendReceipt {
  receipt: Receipt;
  /** the client's copy, or why there is none */
  client: { copy: Receipt } | { no: string };
}
const utc = (t: number) => `${new Date(t).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
const party = (id: string) => PARTY[id]?.name ?? id;
const place = (id: string) => LOC[id]?.name ?? id;
const faultsOf = (fs: Fault[] = []) => fs.map((f) => ({ check: f.check, why: f.why }));
/** A shipment as it stood just before a moment, from its own history. */
const asOf = (s: ShipmentState, t: number) => project(s.events.filter((e) => e.recordedAt < t), t).get(s.id);

interface Spent {
  id: string;
  at: number;
  inr: number | null;
}
/** The items behind a day's total. The total is the gate's own; items that do not add up to it are not shown as if they did. */
function spentLine(items: Spent[], total: number, at: number) {
  const known = items.every((i) => i.inr != null);
  if (known !== Number.isFinite(total) || (known && Math.abs(items.reduce((a, i) => a + i.inr!, 0) - total) > 0.005)) throw new Error('What was done alone in the 24 hours before could not be added up, so no receipt was made.');
  return { from: at - DAY, actions: items.length, inr: known ? total : null, items };
}
/** The shared limit as one more row, where there was one. */
const sharedRow = ({ line: l }: ReturnType<typeof sharedLine>) => (l.perDayInr == null || !('ok' in l) ? [] : [{ limit: 'sharedInr', inr: l.comesTo as number | null, most: l.perDayInr, ok: l.ok }]);
/** Each limit, and what the step came to against it. */
const tested = (on: boolean, rows: [limit: string, inr: number | null, most: number][]) => rows.map(([limit, inr, most]) => ({ limit, inr, most, ok: on && inr != null && inr <= most }));

// ---------- a booking ----------
const BOOKING_WRITES = ['AGENT_BOOKING_DECIDED', 'AGENT_BOOKING_MADE', 'SPOT_AWARDED', 'TENDER_SENT', 'TENDER_RESPONSE'];
export async function bookingReceipt(proposalId: string, x: SpendInput): Promise<SpendReceipt> {
  const { events } = x;
  const p = projectBookings(events).proposals.get(proposalId);
  if (!p) throw new Error('There is no such booking.');
  const all = new Map([...(x.archived ?? []), ...x.shipments]);
  const orders = projectOrders(events, all, x.now);
  const load = orders.loads.get(p.loadId);
  const { made } = p;
  const when = made?.at ?? p.decided?.at ?? x.now;
  const state = made ? 'done' : p.status;

  const out: Part[] = [];
  const add = collect(out);
  const info = EXISTING['carrier.booking'];
  add('about', { what: 'booking', duty: info.id, job: info.name, agent: AGENT[info.agent].name, action: 'book', actionName: 'Book a carrier', reference: p.loadRef, shipments: [], load: { id: p.loadId, ref: p.loadRef }, workspace: x.workspace, simulated: true, state, madeAt: x.now });
  add('rule', { action: 'book', mayGoAlone: true, contacts: 'carrier', writes: BOOKING_WRITES, triedInTwinFirst: true, mayNot: info.mayNot });
  add('proposal', { id: p.id, at: p.at, action: 'book', name: 'Carrier booking', target: { kind: 'load', id: p.loadId, ref: p.loadRef }, contacts: 'carrier' });
  add('reason', { title: `Book a carrier for ${p.loadRef}`, reason: p.legs.map((g) => `Leg ${g.legSeq}, ${place(g.from)} to ${place(g.to)}: ${g.options.length ? `the first of ${g.options.length} that passed the checks` : 'nobody passed the checks'}.`).join(' ') });
  add('evidence', { text: `Planned delivery ${utc(p.plannedDelivery)}, required by ${utc(p.requiredAt)}.`, source: p.loadId });
  if (p.arrival) add('evidence', { text: `Predicted arrival ${utc(p.arrival.p50)}, an estimate: 8 in 10 between ${utc(p.arrival.p10)} and ${utc(p.arrival.p90)}.`, source: 'twin' });

  // a load is in no shipment's history, so these facts carry no place
  const { record } = await histories([], add);
  const known = events.filter((e) => e.recordedAt <= p.at && !isSeal(e));
  const offers = new Set(known.flatMap((e) => (e.type === 'SPOT_OFFERED' && e.offer.loadId === p.loadId ? [e.offer.id] : [])));
  for (const e of known.filter((e) => (e.type === 'LOAD_PLANNED' && e.load.id === p.loadId) || (e.type === 'TENDER_SENT' && e.tender.loadId === p.loadId) || (e.type === 'TENDER_RESPONSE' && e.loadId === p.loadId) || (e.type === 'SPOT_OFFERED' && offers.has(e.offer.id)) || (e.type === 'SPOT_BID' && offers.has(e.bid.offerId))).slice(-20)) record('fact', e);
  const chosen = new Map(made?.legs.map((l) => [l.legSeq, l]));
  for (const g of p.legs) {
    const who = chosen.get(g.legSeq)?.partyId ?? g.options[0]?.partyId;
    if (g.options.find((o) => o.partyId === who)?.price.kind !== 'contract') continue;
    const card = known.filter((e) => e.type === 'RATECARD_PUBLISHED' && e.card.id === `rc:${who}:${g.from}:${g.to}`).pop();
    if (card) record('fact', card);
  }
  add('options', {
    legs: p.legs.map((g) => ({
      legSeq: g.legSeq,
      from: place(g.from),
      to: place(g.to),
      options: g.options.map((o) => ({ partyId: o.partyId, name: party(o.partyId), rank: o.rank, rateInr: o.price.rateInr, kind: o.price.kind, price: PRICE_LABEL[o.price.kind], complete: o.price.complete, ...(o.price.estimate ? { estimate: o.price.estimate } : {}), why: o.price.why })),
      leftOut: g.leftOut.map((l) => ({ name: party(l.partyId), why: l.why })),
      chosen: chosen.get(g.legSeq)?.partyId ?? null,
    })),
  });

  // ---- as it stood just before ----
  const before = events.filter((e) => e.recordedAt < when);
  const then = projectBookings(before);
  const ordersThen = projectOrders(before, all, when);
  const past = new Map<string, ShipmentState>();
  for (const o of then.proposals.values()) {
    const s = o.made && all.get(ordersThen.loads.get(o.loadId)?.shipmentId ?? '');
    const was = s && asOf(s, when);
    if (was) past.set(was.id, was);
  }
  const c = { events: before, loads: ordersThen.loads, shipments: past, now: when };
  add('check', { at: when, by: 'rules', faults: faultsOf(checkBooking(p, before, when)) });
  // a booking made later than it was proposed was tried again, and that second result is not kept in the log
  const r = p.rehearsal;
  if (made?.alone && r?.verdict !== 'better') add('twin', { verdict: 'not kept', why: `The result it went ahead on was not kept.${r ? ` On the proposal: ${r.why}` : ''}`, at: r?.at ?? p.at });
  else if (r) add('twin', { verdict: r.verdict, why: r.why, at: r.at });
  const lim = then.limits;
  const on = booksAlone(lim);
  const agents = projectAgents(before);
  add('mode', { mode: on ? 'alone' : 'propose', stopped: isStopped(agents, 'carrier.booking'), at: when });
  add('earned', bookingStanding(then, c));
  const bare = { perBookingInr: lim.perBookingInr, perDayInr: lim.perDayInr };
  add('limits', { inForce: bare, ...(lim.at ? { setAt: lim.at } : {}), ...(made ? { applied: made.limits } : {}) });
  // the desk's own, and the autopilot's tenders that nobody turned down: one day's limit covers both
  const desk = [...then.proposals.values()];
  const own = new Set(desk.flatMap((o) => o.made?.legs.map((l) => l.tenderId) ?? []));
  const open = new Set([...c.loads.values()].flatMap((l) => l.legs.flatMap((g) => g.tenders.filter((t) => t.status === 'sent' || t.status === 'accepted').map((t) => t.id))));
  const items: Spent[] = [
    ...desk.flatMap((o) => (o.made?.alone && o.made.at > when - DAY ? [{ id: o.id, at: o.made.at, inr: o.made.costInr }] : [])),
    ...before.flatMap((e) => (e.type === 'TENDER_SENT' && e.actor === 'system' && e.recordedAt > when - DAY && !own.has(e.tender.id) && open.has(e.tender.id) ? [{ id: e.tender.id, at: e.recordedAt, inr: e.tender.rateInr }] : [])),
  ];
  const spent = spentLine(items, deskSpent(then, c), when);
  add('spent', spent);
  const cost = made?.costInr ?? p.totalInr;
  add('money', { proposedInr: p.totalInr, ...(made ? { doneInr: made.costInr } : {}) });
  const shared = sharedLine(before, when, cost, !!made?.alone, spent.inr ?? Infinity);
  add('shared', shared.line);
  add('allowed', { by: made?.alone ? 'limits' : made || p.decided ? 'a person' : 'nobody', on, tests: [...tested(on, [['perBookingInr', cost, lim.perBookingInr], ['perDayInr', spent.inr == null ? null : spent.inr + cost, lim.perDayInr]]), ...sharedRow(shared)], waits: made?.alone ? [] : p.waits });

  if (p.decided) add('decision', { decision: p.decided.decision, at: p.decided.at, by: 'a person' });
  else add('decision', { decision: made?.alone ? 'alone, within limits' : 'none yet', by: made?.alone ? 'nobody' : null });
  const said = [p.decided?.reason, p.cancelled?.reason && `cancelled because ${p.cancelled.reason}`].filter(Boolean).join('; ');
  add('people', { ...(p.decided ? { decidedBy: x.nameOf(p.decided.by) } : {}), ...(said ? { said } : {}), ...(lim.by ? { limitsSetBy: x.nameOf(lim.by) } : {}), ...(shared.by ? { sharedSetBy: x.nameOf(shared.by) } : {}) });
  if (made) {
    const mine = new Set(made.legs.map((l) => l.tenderId));
    const wrote = events.filter((e) => (e.type === 'AGENT_BOOKING_DECIDED' && e.proposalId === p.id && e.decision === 'approved') || (e.type === 'AGENT_BOOKING_MADE' && e.proposalId === p.id) || (e.type === 'TENDER_SENT' && mine.has(e.tender.id)) || (e.type === 'TENDER_RESPONSE' && mine.has(e.tenderId)) || (e.type === 'SPOT_AWARDED' && offers.has(e.offerId) && e.recordedAt >= made.at));
    add('done', { proposalId: p.id, at: made.at, alone: made.alone, by: made.alone ? 'the agent' : 'a person', wrote: wrote.map((e) => e.id) });
    for (const e of wrote) record('effect', e);
    const o = bookingOutcome(p, orders.loads, (id) => all.get(id));
    if (p.cancelled) add('outcome', { good: false, why: 'A person cancelled it afterwards.', at: p.cancelled.at });
    else if (o.legsDone > 0 && o.legsDone === made.legs.length) add('outcome', { good: o.legsOnTime === o.legsDone, why: `${o.legsOnTime} of ${o.legsDone} leg${o.legsDone === 1 ? '' : 's'} it booked ran on time.`, at: x.now });
    else add('outcome', { good: null, why: 'Not known yet.', at: null });
  }
  const receipt = await finish(out, 2);

  const clients = new Set([load?.clientId, ...(load?.orderIds ?? []).map((id) => orders.orders.get(id)?.clientId)].filter(Boolean));
  if (!load || clients.size !== 1) return { receipt, client: { no: load ? 'The load carries more than one client’s orders.' : 'Its load is not on record, so it belongs to no one client.' } };
  const mine = [p.loadRef, all.get(load.shipmentId ?? '')?.plan.ref ?? ''];
  const carriers = p.legs.flatMap((g) => [...g.options, ...g.leftOut].map((o) => party(o.partyId)));
  const others = [...namesBut(load.clientId, mine, all.values()), ...[...orders.loads.values()].flatMap((l) => (l.id === load.id ? [] : [l.ref])), ...carriers];
  return { receipt, client: { copy: clientCopy(receipt, null, others) } };
}

// ---------- a move ----------
const MOVE_WRITES = ['MITIGATION', 'OPS_PLAN_DECIDED', 'OPS_ACTED_ALONE'];
/** What the room ordered alone in the 24 hours before, move by move. The rule is `spentAlone` in ops.ts, which gives the total. */
function roomItems(before: KernelEvent[], at: number): Spent[] {
  const plans = new Map(before.flatMap((e): [string, Plan][] => (e.type === 'OPS_PLAN' ? [[e.plan.id, e.plan]] : [])));
  const lately = before.filter((e) => e.recordedAt > at - DAY);
  const recorded = new Set(lately.flatMap((e) => (e.type === 'OPS_ACTED_ALONE' ? [e.planId] : [])));
  const out = new Map<string, Spent>();
  const put = (id: string, when: number, inr: number | null) => {
    const was = out.get(id);
    if (!was || (was.inr != null && (inr == null || inr > was.inr))) out.set(id, { id, at: was?.at ?? when, inr });
  };
  for (const e of lately) {
    if (e.type === 'MITIGATION' && e.actor === 'system') put(`${e.shipmentId}:${e.kind}:${e.legSeq}`, e.recordedAt, e.costInr);
    if (!(e.type === 'OPS_ACTED_ALONE' || (e.type === 'OPS_PLAN_DECIDED' && e.auto && !e.rejected && !recorded.has(e.planId))) || !e.approved.length) continue;
    const moves = e.approved.map((id) => plans.get(e.planId)?.actions.find((a) => a.id === id));
    if (moves.every((m) => !!m)) for (const m of moves) put(`${m!.sid}:${m!.kind}:${m!.legSeq}`, e.recordedAt, m!.costInr);
    else put(e.planId, e.recordedAt, e.type === 'OPS_ACTED_ALONE' ? e.costInr : null);
  }
  return [...out.values()];
}
export async function moveReceipt(planId: string, moveId: string, x: SpendInput): Promise<SpendReceipt> {
  const all = new Map([...(x.archived ?? []), ...x.shipments]);
  const plan = projectPlans(x.events).find((o) => o.id === planId);
  const a = plan?.actions.find((o) => o.id === moveId);
  if (!plan || !a) throw new Error('There is no such move.');
  const ship = all.get(a.sid);
  if (!ship) throw new Error('The shipment it is for is not on record.');
  // a delivered shipment takes its events out of the log, so they are read from its own history as well
  const events = [...new Map([...x.events, ...ship.events].map((e) => [e.id, e])).values()].sort((m, n) => m.recordedAt - n.recordedAt);
  const order = events.find((e) => e.type === 'MITIGATION' && e.shipmentId === a.sid && e.planId === plan.id && e.kind === a.kind && e.legSeq === a.legSeq) as Extract<KernelEvent, { type: 'MITIGATION' }> | undefined;
  const approvedIn = (type: 'OPS_PLAN_DECIDED' | 'OPS_ACTED_ALONE') => events.find((e) => e.type === type && e.planId === plan.id && e.approved.includes(a.id));
  const decided = approvedIn('OPS_PLAN_DECIDED') as Extract<KernelEvent, { type: 'OPS_PLAN_DECIDED' }> | undefined;
  const acted = approvedIn('OPS_ACTED_ALONE') as Extract<KernelEvent, { type: 'OPS_ACTED_ALONE' }> | undefined;
  const alone = order?.actor === 'system';
  if (!order && decided) throw new Error('It was approved and never ordered: the shipment had closed, or already had this move. There is nothing to make a receipt for.');
  if (order && !decided) throw new Error('The decision behind it is not on record yet. Try again in a moment.');
  if (alone && !acted) throw new Error('It was ordered before the ops room recorded the limits it applied, so no receipt can show them.');
  if (alone && acted!.limits.perDayInr == null) throw new Error('It was ordered before the ops room had a ceiling for a day, so no receipt can show one.');
  // a person who decided the plan without this move turned it down; a plan the room closed alone still leaves it to a person
  const turnedDown = !order && !!plan.decided && (plan.decided.rejected || !plan.decided.auto) ? plan.decided : undefined;
  const when = order?.recordedAt ?? turnedDown?.at ?? x.now;

  const out: Part[] = [];
  const add = collect(out);
  const info = EXISTING['lead.room'];
  const lever = LEVER[a.kind];
  const id = `${plan.id}/${a.id}`;
  add('about', { what: 'move', duty: info.id, job: info.name, agent: AGENT[info.agent].name, action: a.kind, actionName: lever.label, reference: a.ref, shipments: [{ id: ship.id, ref: ship.plan.ref }], plan: { id: plan.id, ref: plan.ref }, workspace: x.workspace, simulated: x.workspace === 'sandbox', state: order ? 'done' : turnedDown ? 'refused' : 'waiting', madeAt: x.now });
  add('rule', { action: a.kind, mayGoAlone: true, contacts: 'none', writes: MOVE_WRITES, triedInTwinFirst: true, mayNot: info.mayNot });
  add('proposal', { id, at: plan.createdAt, action: a.kind, name: lever.label, move: { id: a.id, planId: plan.id, legSeq: a.legSeq }, target: { kind: 'shipment', id: ship.id, ref: a.ref, shipmentId: ship.id }, contacts: 'none' });
  add('reason', { title: `${lever.label} at ${a.where}`, reason: `For ${plan.incidentTitle}. ${lever.what}.` });
  if (a.reason) add('evidence', { text: `${AGENT[a.by].name}: ${a.reason.replace(`${AGENT[a.by].name}: `, '')}`, source: plan.mode === 'agents' ? 'claude' : 'rules' });
  if (plan.weather) add('evidence', { text: `Assumed in every forecast: ${plan.weather.name}. An estimate, not measured.`, source: plan.weather.id });

  const { record, chains, seals } = await histories([ship], add);
  const known = chains.get(ship.id)!.order.filter((e) => e.recordedAt <= plan.createdAt);
  for (const e of [...known.filter((o) => o.type === 'SHIPMENT_CREATED').slice(0, 1), ...known.filter((o) => o.type === 'MILESTONE').slice(-LATEST)]) record('fact', e);

  // ---- as it stood just before ----
  const before = events.filter((e) => e.recordedAt < when);
  const then = new Map<string, ShipmentState>();
  const inPlan = new Set(plan.actions.map((o) => o.sid));
  for (const s of all.values()) {
    const was = inPlan.has(s.id) || s.mitigations?.length ? asOf(s, when) : undefined;
    if (was) then.set(was.id, was);
  }
  add('check', { at: when, by: 'rules', faults: faultsOf(checkMoves(plan, acted && alone ? acted.approved : [a.id], then).get(a.id)) });
  const pc = (v: number) => `${Math.round(v * 100)}%`;
  add('twin', { verdict: a.savedH > 0 || a.pPlan < a.pBase ? 'better' : 'no better', why: `Chance of a late delivery ${pc(a.pBase)} without it and ${pc(a.pPlan)} with it, about ${a.savedH} hours sooner: simulated, when the plan was made.`, at: plan.createdAt });
  const lim = projectLimits(before);
  const on = actsAlone(lim);
  add('mode', { mode: on ? 'alone' : lim.level === 0 ? 'brief' : 'propose', stopped: isStopped(projectAgents(before), 'lead.room'), at: when });
  const standing = standings(acceptance(decidedMoves(projectPlans(before), before)), projectReviews(before).values(), projectBars(before)).find((s) => s.kind === a.kind);
  add('earned', { earned: !!standing?.earned, why: standing?.why ?? '' });
  const { by: _by, at: _at, ...inForce } = lim;
  add('limits', { inForce, ...(lim.at ? { setAt: lim.at } : {}), ...(alone ? { applied: acted!.limits } : {}) });
  const spent = spentLine(roomItems(before, when), roomSpent(before, when), when);
  add('spent', spent);
  const cost = order?.costInr ?? a.costInr;
  add('money', { proposedInr: a.costInr, ...(order ? { doneInr: order.costInr } : {}), avoidedInr: a.avoidedInr });
  // the plan's budget and the day are shared by every move ordered alone with it
  const moves = (alone ? acted!.approved : [a.id]).map((m) => ({ moveId: m, inr: m === a.id ? cost : (plan.actions.find((o) => o.id === m)?.costInr ?? 0) }));
  const together = moves.reduce((n, m) => n + m.inr, 0);
  add('together', { planId: plan.id, moves, inr: together });
  const shared = sharedLine(before, when, together, alone);
  add('shared', shared.line);
  const tests = [...tested(on, [['perActionInr', cost, lim.perActionInr], ['perIncidentInr', together, lim.perIncidentInr], ['perDayInr', spent.inr == null ? null : spent.inr + together, lim.perDayInr]]), ...sharedRow(shared)];
  const waits = alone ? [] : [...(standing?.earned ? [] : ['This kind of move had not earned being ordered alone.']), ...(a.avoidedInr >= cost ? [] : ['It costs more than it is expected to avoid.']), ...sharedWaits(together, before, when)];
  add('allowed', { by: alone ? 'limits' : order || turnedDown ? 'a person' : 'nobody', on, tests, waits });

  if (alone) add('decision', { decision: 'alone, within limits', by: 'nobody' });
  else if (order || turnedDown) add('decision', { decision: order ? 'approved' : 'refused', at: order ? decided!.recordedAt : turnedDown!.at, by: 'a person' });
  else add('decision', { decision: 'none yet', by: null });
  const why = turnedDown && events.flatMap((e) => (e.type === 'MOVE_DECLINED' && e.planId === plan.id && e.moveId === a.id ? [e.reason] : [])).pop();
  const person = order && !alone ? decided!.actor : turnedDown?.by;
  add('people', { ...(person ? { decidedBy: x.nameOf(person) } : {}), ...(why ? { said: why } : {}), ...(lim.by ? { limitsSetBy: x.nameOf(lim.by) } : {}), ...(shared.by ? { sharedSetBy: x.nameOf(shared.by) } : {}) });
  if (order) {
    const wrote = [order, decided!, ...(alone ? [acted!] : [])] as KernelEvent[];
    add('done', { proposalId: id, at: order.recordedAt, alone, by: alone ? 'the agent' : 'a person', wrote: wrote.map((e) => e.id) });
    for (const e of wrote) record('effect', e);
    const v = reviewPlan(plan, all, (s) => shipSla(s).etaDriftH, x.now)?.moves.find((m) => m.id === a.id)?.verdict;
    if (v === 'on time' || v === 'late anyway') add('outcome', { good: v === 'on time', why: v === 'on time' ? 'The shipment was delivered on time. That does not show the move was the reason.' : 'The shipment was delivered late anyway.', at: ship.actualDelivery! });
    else add('outcome', { good: null, why: 'Not known yet.', at: null });
  }
  seals();
  const receipt = await finish(out, 2);
  return { receipt, client: { copy: clientCopy(receipt, ship, namesBut(ship.plan.clientId, [ship.plan.ref], all.values())) } };
}
