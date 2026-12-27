// The most all agents could do in a day (#1382): the figure by rule equals a search of every sequence through the functions the
// gates use, and the solver's own answer; no random run of the real gates goes above it; and the ops room's open end is real.
import { ok, done } from './_ok';
import { projectAgents, limitErrors, type AgentBook } from '../../src/kernel/agents/book';
import { bookOf, decideEvents, doneEvents, guardAgents, limitsEvent, modeEvent, recordRun, aloneNow, type GateCtx } from '../../src/kernel/agents/gate';
import { effectId, makeFacts, type Draft, type DutyModule } from '../../src/kernel/agents/contract';
import { DUTY_IDS } from '../../src/kernel/agents/registry';
import { aloneErrors as bookingErrors, bookingEvents, draftBooking, guardAutopilot, guardBooking, projectBookings, proposeBooking, type BookingBook, type BookingCtx } from '../../src/kernel/bookingagent';
import { decisionEvents, projectPlans, withinLimits, type Limits } from '../../src/kernel/ops';
import { mayGoAlone } from '../../src/kernel/financeaudit';
import { candidatesFor } from '../../src/kernel/mitigate';
import { projectOrders, scorecards, tenderEvent } from '../../src/kernel/orders';
import { projectAudit } from '../../src/kernel/audit';
import { sampleSeed } from '../../src/kernel/samplecards';
import { SITUATIONS } from '../../src/kernel/academy';
import '../../src/kernel/lessons';
import type { Rehearsal } from '../../src/kernel/agents/rehearse';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';
import { rng } from '../../src/kernel/ids';
import { askRule, changeLine, channelsOf, CHEAPEST_MOVE_INR, exposureModel, openMoves, proveWorstDay, settingsOf, stepInr, stepText, withChange, worstDay, type ExposureSettings } from '../../src/kernel/exposure';

const H = 36e5;
const T0 = Date.UTC(2026, 11, 1);
const zero = settingsOf([], 'sandbox');
const D = 'finance.audit' as const;
const duty = (s: ExposureSettings, limits: { perDay: number; perActionInr: number; perDayInr: number }, id: string = D): ExposureSettings => ({ ...s, duties: s.duties.map((d) => (d.id === id ? { ...d, mode: 'alone', limits } : d)) });
const booked = (s: ExposureSettings, perBookingInr: number, perDayInr: number) => withChange(s, { booking: { perBookingInr, perDayInr } });
const room = (s: ExposureSettings, perActionInr: number, perIncidentInr: number) => withChange(s, { room: { level: 2, perActionInr, perIncidentInr } });

// ---------- where everything starts ----------
ok('with nothing set, agents can spend nothing and send nothing alone', worstDay(zero).moneyInr === 0 && !worstDay(zero).channels.length && !worstDay(zero).messages.kinds.length && worstDay(zero).messages.perNegotiation === 0);
ok('and the settings read from the log cover every job', DUTY_IDS.every((d) => zero.duties.some((x) => x.id === d && x.mode === 'shadow')));

// ---------- the example in the issue ----------
const ex = worstDay(room(booked(duty(zero, { perDay: 10, perActionInr: 25_000, perDayInr: 1_00_000 }), 50_000, 2_00_000), 20_000, 60_000));
ok('bookings and invoices add up, and the actions that reach the total are named', ex.boundedInr === 3_00_000 && ex.steps.map(stepText).join(' | ') === '4 invoices at ₹25,000 | 4 bookings at ₹50,000', ex.steps.map(stepText).join(' | '));
ok('the ops room has no ceiling for a day, so there is no figure for everything together', ex.moneyInr === null && stepText(ex.endless!) === '3 moves at ₹20,000');
ok('a total that is not a whole number of actions ends with a smaller one', stepText(worstDay(booked(zero, 50_000, 1_20_000)).steps[0]) === '2 bookings at ₹50,000 and 1 at ₹20,000');
ok('the steps always add up to the figure', [[7, 20], [0.1, 0.3], [1e5 / 3, 1e5], [5, 3]].every(([a, b]) => { const w = worstDay(booked(zero, a, b)); return Math.abs(w.steps.reduce((n, x) => n + stepInr(x), 0) - b) < 1e-6 && w.steps.every((x) => x.eachInr <= a + 1e-9 && x.lastInr <= a + 1e-9); }));

// ---------- what switches a part off ----------
const full = room(booked(duty(zero, { perDay: 3, perActionInr: 10_000, perDayInr: 20_000 }), 10_000, 30_000), 10_000, 40_000);
ok('a stopped part counts for nothing', !channelsOf({ ...full, room: { ...full.room, stopped: true }, booking: { ...full.booking, stopped: true }, duties: full.duties.map((d) => ({ ...d, stopped: true })) }).length);
ok('so does a job that only proposes, or with no actions a day', !channelsOf(duty(zero, { perDay: 0, perActionInr: 1e6, perDayInr: 1e6 })).length && !channelsOf({ ...zero, duties: zero.duties.map((d) => ({ ...d, mode: 'propose' as const, limits: { perDay: 9, perActionInr: 9, perDayInr: 9 } })) }).length);
ok('bookings are the sandbox’s alone; the ops room is not', channelsOf({ ...full, workspace: 'live' }).map((c) => c.id).join() === 'finance.audit,lead.room');
const talks = { ...full, outreach: { kinds: ['status' as const], stopped: false }, negotiation: { floorPct: 5, ceilingPct: 5, rounds: 3, stopped: false } };
ok('and no message leaves alone in the live workspace', worstDay(talks).messages.kinds.length === 1 && worstDay(talks).messages.perNegotiation === 3 && !worstDay({ ...talks, workspace: 'live' }).messages.kinds.length && worstDay({ ...talks, workspace: 'live' }).messages.perNegotiation === 0);
ok('a job that spends nothing is counted by its actions, not in rupees', (() => { const c = channelsOf(duty(zero, { perDay: 5, perActionInr: 1000, perDayInr: 1000 }, 'intake.post'))[0]; return c.perDayInr === 0 && c.actions === 5 && c.records.includes('record steps on shipments'); })());
const ev = (type: string, body: object, at = T0, actor = 'boss') => ({ id: `${type}${at}`, aggregateId: 'x', shipmentId: '_agents', type, occurredAt: at, recordedAt: at, source: 'manual', actor, ...body }) as unknown as KernelEvent;
const LOG = [ev('AGENT_MODE_SET', { duty: D, mode: 'alone' }), ev('AGENT_LIMITS_SET', { duty: D, limits: { perDay: 4, perActionInr: 100, perDayInr: 300 } }), ev('AGENT_BOOKING_LIMITS_SET', { perBookingInr: 50, perDayInr: 200 }), ev('OPS_LIMITS_SET', { level: 2, perActionInr: 5000, perIncidentInr: 9000 }), ev('OUTREACH_ALONE_SET', { kinds: ['pod'] })];
const read = settingsOf(LOG, 'sandbox');
ok('the settings in force are read from the log', worstDay(read).boundedInr === 500 && worstDay(read).endless !== null && read.outreach.kinds.join() === 'pod');
ok('stopping the Checker leaves everything that spends to a person', !channelsOf(settingsOf([...LOG, ev('AGENT_STOPPED', { scope: 'checker' }, T0 + 1)], 'sandbox')).length);
ok('stopping one agent stops its share', channelsOf(settingsOf([...LOG, ev('AGENT_STOPPED', { scope: 'finance' }, T0 + 1)], 'sandbox')).map((c) => c.id).join() === 'carrier.booking'); // Finance sits in the ops room too

// ---------- against a search of every sequence, through the gates' own checks ----------
/** Tries every sequence of whole-rupee actions, each let through by `may`, and returns the largest total. */
const search = (may: (spent: number[], cost: number) => boolean, top: number): number => {
  let best = 0;
  const seen = new Set<string>();
  const go = (spent: number[]) => {
    const sum = spent.reduce((a, b) => a + b, 0);
    if (seen.has(`${spent.length}:${sum}`)) return; // the checks read only how many and how much
    seen.add(`${spent.length}:${sum}`);
    best = Math.max(best, sum);
    for (let c = 1; c <= top; c++) if (may(spent, c)) go([...spent, c]);
  };
  go([]);
  return best;
};
const agentBook = (limits: object, spent: number[]) => ({ modes: { [D]: 'alone' }, limits: { [D]: limits }, stops: new Map(), changes: [], ai: [], proposals: new Map(spent.map((c, i) => [`p${i}`, { duty: D, done: { at: T0, alone: true, moneyInr: c } }])) }) as unknown as AgentBook;
let tried = 0,
  wrong = '';
for (let perDay = 0; perDay <= 4; perDay++)
  for (let one = 0; one <= 5; one++)
    for (let day = 0; day <= 9; day++) {
      const l = { perDay, perActionInr: one, perDayInr: day };
      const most = search((spent, c) => !limitErrors(agentBook(l, spent), D, c, T0 + 1).length, 7);
      tried++;
      if (worstDay(duty(zero, l)).moneyInr !== most) wrong = `${JSON.stringify(l)}: ${worstDay(duty(zero, l)).moneyInr}, searched ${most}`;
    }
ok(`a job’s worst day equals the largest total any sequence reaches (${tried} settings)`, !wrong, wrong);
const bookBook = (per: number, day: number, spent: number[]) => ({ limits: { perBookingInr: per, perDayInr: day }, changes: [], proposals: new Map(spent.map((c, i) => [`p${i}`, { id: `p${i}`, loadId: `x${i}`, legs: [], status: 'booked', made: { alone: true, at: T0, costInr: c, legs: [] } }])) }) as unknown as BookingBook;
const empty = { events: [], loads: new Map(), shipments: new Map(), now: T0 + 1 } as Parameters<typeof bookingErrors>[2];
wrong = '';
tried = 0;
for (let per = 0; per <= 6; per++)
  for (let day = 0; day <= 11; day++) {
    // "not earned" is the one reason that is no limit: the worst day assumes it is
    const most = search((spent, c) => !bookingErrors({ loadId: 'n', totalInr: c, legs: [], plannedDelivery: 0, requiredAt: 1 } as unknown as Parameters<typeof bookingErrors>[0], bookBook(per, day, spent), empty).filter((x) => !/not earned/.test(x)).length, 8);
    tried++;
    if (worstDay(booked(zero, per, day)).moneyInr !== most) wrong = `${per}/${day}: ${worstDay(booked(zero, per, day)).moneyInr}, searched ${most}`;
  }
ok(`and so does a day of bookings (${tried} settings)`, !wrong, wrong);
wrong = '';
for (const [per, plan] of [[4000, 4000], [5000, 14_000], [7000, 21_000], [9000, 10_000]]) {
  const actions = Array.from({ length: 6 }, (_, i) => ({ id: `a${i}`, kind: 'HOT_BOX', costInr: i < 5 ? per : plan % per || per, avoidedInr: 1e6, uses: [] }));
  const l: Limits = { level: 2, perActionInr: per, perIncidentInr: plan };
  const ids = withinLimits({ actions, resources: [] } as unknown as Parameters<typeof withinLimits>[0], l, new Set(['HOT_BOX' as const]));
  const most = actions.filter((a) => ids.includes(a.id)).reduce((n, a) => n + a.costInr, 0);
  if (stepInr(worstDay(room(zero, per, plan)).endless!) !== most) wrong = `${per}/${plan}: ${most}`;
}
ok('one plan of the ops room can use all of its budget, and no more', !wrong, wrong);

// ---------- the solver, apart from the rule ----------
const r = rng(1382);
const pick = (n: number) => Math.floor(r() * n);
let agree = 0,
  none = 0,
  said = '';
const N = 150;
for (let i = 0; i < N; i++) {
  let s = zero;
  if (r() < 0.8) s = duty(s, { perDay: pick(12), perActionInr: pick(9) * 7_350.5, perDayInr: pick(9) * 21_000 });
  if (r() < 0.5) s = duty(s, { perDay: pick(9), perActionInr: pick(5) * 100, perDayInr: pick(5) * 100 }, 'intake.post');
  if (r() < 0.8) s = booked(s, pick(9) * 13_333, pick(9) * 50_000);
  if (r() < 0.3) s = room(s, pick(9) * 2500, pick(9) * 10_000);
  const p = await proveWorstDay(s);
  if (p.status === 'agrees') agree++;
  else said = `${p.status} ${p.moneyInr} ${worstDay(s).moneyInr}\n${exposureModel(s)}`;
  if (p.moneyInr === null) none++;
}
ok(`the solver’s most equals the rule’s on ${N} random settings`, agree === N, said);
ok('and it finds no ceiling where the rule finds none', none > 5 && none < N, `${none}`);

// ---------- random runs of the agents' gate ----------
const inv = (id: string, amount: number, at: number) => ({ id: `r${id}`, aggregateId: id, shipmentId: 'S1', type: 'INVOICE_RECEIVED', invoice: { id, partyId: 'TCI', number: `N-${id}`, date: at, ccy: 'INR', total: amount, lines: [{ n: 1, code: 'TAX', description: 'GST', ref: '', amount }] }, occurredAt: at, recordedAt: at, source: 'manual', actor: 'u1' }) as unknown as KernelEvent;
const audit: DutyModule = {
  id: D,
  propose: (f) => {
    const paid = new Set(f.events.flatMap((e) => (e.type === 'INVOICE_APPROVED' ? [e.invoiceId] : [])));
    return f.events.flatMap((e): Draft[] => (e.type !== 'INVOICE_RECEIVED' || paid.has(e.invoice.id) ? [] : [{ action: 'approve', target: { kind: 'invoice', id: e.invoice.id, ref: e.invoice.id }, key: `v1:${e.invoice.total}`, title: `Approve ${e.invoice.id}`, reason: 'Every line matches the contract.', evidence: [{ text: `Total ${e.invoice.total}`, source: e.id }], moneyInr: e.invoice.total, contacts: 'none' }]));
  },
  effects: (p, _f, by) => [{ id: effectId(p), aggregateId: p.target.id, shipmentId: 'S1', type: 'INVOICE_APPROVED', invoiceId: p.target.id, amount: p.moneyInr!, occurredAt: by.at, recordedAt: by.at, source: 'manual', actor: by.actor } as KernelEvent],
  compare: () => null,
  outcome: (_p, f, at) => (f.events.some((e) => e.recordedAt > at + H) ? { good: true, why: 'Nothing came back.' } : null),
};
const mods = { [D]: audit };
let log: KernelEvent[] = [];
let now = T0;
const gctx = (): GateCtx => ({ facts: makeFacts({ events: [...log], shipments: new Map(), exceptions: [], staging: [], incidents: [], workspace: 'sandbox' }), role: 'admin', me: 'admin', now, runner: 'page' });
const put = (evs: KernelEvent[]) => {
  if (!evs.length) return;
  guardAgents(evs, mods, gctx());
  log.push(...evs);
};
put([modeEvent(D, 'propose', gctx())]);
for (let i = 0; i < 16; i++) {
  now += 26 * H;
  log.push(inv(`E${i}`, 100, now));
  put(recordRun(mods, gctx()));
  now += H;
  put(decideEvents([...bookOf(gctx().facts).proposals.values()].find((p) => p.status === 'waiting')!.id, 'approved', undefined, mods, gctx()));
}
now += 2 * H;
put([modeEvent(D, 'alone', gctx())]);
const earned = [...log];
const start = now;
/** the most in any window of 24 hours, read from the log */
const window = (xs: { at: number; inr: number }[]) => xs.reduce((m, x) => { const w = xs.filter((y) => y.at >= x.at && y.at < x.at + 24 * H); return { inr: Math.max(m.inr, w.reduce((a, y) => a + y.inr, 0)), n: Math.max(m.n, w.length) }; }, { inr: 0, n: 0 });
let above = '',
  reached = 0,
  acted = 0;
const RUNS = 25;
for (let i = 0; i < RUNS; i++) {
  log = [...earned];
  now = start + 1000;
  const l = { perDay: 1 + pick(5), perActionInr: 200 + pick(8) * 100, perDayInr: 300 + pick(12) * 100 };
  put([limitsEvent(D, l, gctx())]);
  const most = worstDay(settingsOf(log, 'sandbox'));
  let k = 0;
  while (now < start + 60 * H) {
    now += (0.2 + r() * 5) * H;
    for (let n = 1 + pick(3); n--; ) log.push(inv(`X${i}_${k++}`, r() < 0.4 ? l.perActionInr : 50 + pick(1200), now));
    put(recordRun(mods, gctx()));
    // everything the gate lets through goes through, in a random order
    for (;;) {
      now += 2000;
      const may = aloneNow(mods, gctx());
      if (!may.length) break;
      put(doneEvents(may[pick(may.length)].id, true, mods, gctx()));
    }
  }
  const did = [...projectAgents(log).proposals.values()].filter((p) => p.done?.alone).map((p) => ({ at: p.done!.at, inr: p.done!.moneyInr! }));
  const w = window(did);
  acted += did.length;
  if (w.inr > most.moneyInr! || w.n > l.perDay) above = `${JSON.stringify(l)}: ${w.inr} in 24 hours over ${most.moneyInr}`;
  if (w.inr === most.moneyInr) reached++;
}
ok(`no run of the agents’ gate goes above the figure in any 24 hours (${RUNS} runs, ${acted} actions)`, !above && acted > RUNS * 3, above);
ok('and some reach it exactly', reached > 0, `${reached} of ${RUNS}`);

// ---------- random runs of the booking gate ----------
const NOW = Date.UTC(2026, 11, 21, 6);
const cases = Array.from({ length: 9 }, (_, i) => SITUATIONS['booking-load']({ learner: 'u1', lessonId: 'x', attempt: i + 1, now: NOW - H }));
const PAST = NOW - 40 * 24 * H;
const old = Array.from({ length: 14 }, (_, n) => {
  const id = `OLD${n}`;
  const e = (type: string, k: number, body: object) => ({ id: `${id}${type}`, aggregateId: id, shipmentId: id, type, occurredAt: PAST + n * H + k, recordedAt: PAST + n * H + k, source: 'manual', actor: 'u1', ...body }) as unknown as KernelEvent;
  const limits = { perBookingInr: 0, perDayInr: 0 };
  return [
    e('LOAD_PLANNED', 0, { load: { ...cases[0].events.flatMap((x) => (x.type === 'LOAD_PLANNED' ? [x.load] : []))[0], id, ref: id, orderIds: [] } }),
    e('AGENT_BOOKING_PROPOSED', 1, { proposal: { id: `P${id}`, agent: 'carrier', loadId: id, loadRef: id, legs: [{ legSeq: 1, mode: 'road', from: 'X', to: 'Y', leftOut: [], options: [{ partyId: 'P', rank: 1, price: { kind: 'contract', rateInr: 10 } }] }], totalInr: 10, waits: [], limits } }),
    e('AGENT_BOOKING_DECIDED', 2, { proposalId: `P${id}`, decision: 'approved', limits }),
    e('AGENT_BOOKING_MADE', 3, { proposalId: `P${id}`, loadId: id, alone: false, costInr: 10, legs: [{ legSeq: 1, partyId: 'P', rateInr: 10, tenderId: `T${id}` }], limits }),
    e('LOAD_BOOKED', 4, { loadId: id, bookedShipmentId: `S${id}` }),
  ];
}).flat();
const ships = new Map(Array.from({ length: 14 }, (_, i) => { const at = PAST + i * H + 5 * 24 * H; return [`SOLD${i}`, { id: `SOLD${i}`, plan: { ref: '', clientId: 'KES' }, lastEventAt: at, actualDelivery: at, modes: ['road'], events: [], legs: [{ seq: 1, mode: 'road', partyId: 'P', from: 'X', to: 'Y', details: {}, milestones: [{ code: 'DELIVERED', locationId: 'Y', plannedAt: at, act: at }] }] } as unknown as ShipmentState]; }));
const base = [...sampleSeed({ workspace: 'sandbox', now: NOW - H, cards: new Map(), dieselWeeks: new Set(), has: () => false }), ...cases.flatMap((c) => c.events), ...old];
const better: Rehearsal = { verdict: 'better', why: 'In the twin it arrives in time.', key: 'k', at: NOW, runs: 4000 };
const bctx = (extra: KernelEvent[], at: number): BookingCtx => {
  const events = [...base, ...extra].sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1));
  const ord = projectOrders(events, ships, at);
  const a = projectAudit(events, new Map(), ord.loads, undefined, true);
  return { events, loads: ord.loads, shipments: ships, cards: scorecards([], ord.tenders), rateCards: a.cards, evidence: a.evidence, blocked: new Set<string>(), workspace: 'sandbox', role: 'contributor', me: 'u1', now: at, rehearsed: () => ({ ...better, at }) };
};
const cost = draftBooking(bctx([], NOW).loads.get(String(cases[0].facts.loadId)), bctx([], NOW))!.totalInr;
above = '';
acted = 0;
reached = 0;
for (let i = 0; i < 5; i++) {
  const per = Math.round(cost * (1 + r() * 0.6)),
    day = i === 0 ? cost * 2 : Math.round(cost * (1.2 + r() * 4));
  const wrote: KernelEvent[] = [{ ...ev('AGENT_BOOKING_LIMITS_SET', { perBookingInr: per, perDayInr: day }, NOW - 60_000), shipmentId: '_booking' }];
  let at = NOW;
  for (const c of cases) {
    at += Math.round((0.5 + r() * 7) * H);
    const x = bctx(wrote, at);
    const d = draftBooking(x.loads.get(String(c.facts.loadId)), x);
    if (!d) continue;
    const e = proposeBooking(d, x);
    try {
      const doc = [e, ...bookingEvents(e.proposal.id, { alone: true }, { ...x, events: [...x.events, e] })];
      guardBooking(doc, x);
      wrote.push(...doc);
      acted++;
    } catch {
      guardBooking([e], x);
      wrote.push(e);
    }
  }
  const did = [...projectBookings(wrote).proposals.values()].filter((p) => p.made?.alone).map((p) => ({ at: p.made!.at, inr: p.made!.costInr }));
  const w = window(did).inr;
  const most = worstDay(settingsOf(wrote, 'sandbox')).moneyInr!;
  if (w > most) above = `${w} over ${most}`;
  if (w === most) reached++;
}
ok(`no run of the booking gate goes above it either (${acted} bookings alone)`, !above && acted >= 5, above);
ok('and one that fits exactly reaches it', reached > 0);

// the autopilot shares the same day (#1209): the desk books some loads and the autopilot tenders others, some turned down
const auto = new Set(cases.filter((_, i) => i % 2).map((c) => String(c.facts.loadId)));
const piloted = (l: KernelEvent[]) => l.map((e) => (e.type === 'LOAD_PLANNED' && auto.has(e.load.id) ? ({ ...e, load: { ...e.load, autopilot: true } } as KernelEvent) : e));
above = '';
let sent = 0,
  desk = 0;
for (let i = 0; i < 5; i++) {
  const wrote: KernelEvent[] = [{ ...ev('AGENT_BOOKING_LIMITS_SET', { perBookingInr: Math.round(cost * 1.3), perDayInr: Math.round(cost * (1.5 + r() * 2)) }, NOW - 60_000), shipmentId: '_booking' }];
  const did: { at: number; inr: number }[] = [];
  let at = NOW;
  for (const c of cases) {
    at += Math.round((0.5 + r() * 6) * H);
    const x0 = bctx(wrote, at);
    const x = { ...x0, events: piloted(x0.events), loads: projectOrders(piloted(x0.events), ships, at).loads };
    const id = String(c.facts.loadId);
    try {
      if (auto.has(id)) {
        const rateInr = Math.round(cost * (0.4 + r()));
        const e = { ...tenderEvent(x.loads.get(id)!, 1, { partyId: 'TCI', rank: 1, rate: rateInr, ccy: 'INR', rateInr } as Parameters<typeof tenderEvent>[2], 'system', 'system'), occurredAt: at, recordedAt: at } as Extract<KernelEvent, { type: 'TENDER_SENT' }>;
        guardAutopilot([e], () => x);
        const no = r() < 0.3; // turned down: nothing is committed, and the day has its room back
        wrote.push({ ...e, tender: { ...e.tender, sentAt: at, expiresAt: at + 90 * H } } as KernelEvent, { id: `resp${i}${id}`, aggregateId: id, shipmentId: id, type: 'TENDER_RESPONSE', tenderId: e.tender.id, loadId: id, response: no ? 'rejected' : 'accepted', via: 'sim', occurredAt: at + 1, recordedAt: at + 1, source: 'sim', actor: 'sim' } as KernelEvent);
        if (!no) did.push({ at, inr: rateInr }), sent++;
      } else {
        const e = proposeBooking(draftBooking(x.loads.get(id), x)!, x);
        const doc = [e, ...bookingEvents(e.proposal.id, { alone: true }, { ...x, events: [...x.events, e] })];
        guardBooking(doc, x);
        wrote.push(...doc);
        did.push({ at: at + 1, inr: cost }), desk++;
      }
    } catch (x) {
      if (!/24 hours|a booking\./.test(String(x))) throw x;
    }
  }
  const most = worstDay(settingsOf(wrote, 'sandbox')).moneyInr!;
  if (window(did).inr > most) above = `${window(did).inr} over ${most}`;
}
ok(`the desk and the autopilot together stay under it (${desk} bookings, ${sent} tenders)`, !above && desk >= 3 && sent >= 3, above);

// ---------- the ops room's open end ----------
const shipAt = (id: string, ref: string, to: string) => ({ id, mitigations: [], plan: { ref, clientId: 'KES', refs: {}, weightKg: 1000 }, legs: [{ seq: 1, mode: 'ocean', from: 'SHA', to, partyId: 'MAEU', details: {}, milestones: [{ code: 'CUSTOMS_CLEARED' }] }] }) as unknown as ShipmentState;
const lim = { level: 2 as const, perActionInr: 6000, perIncidentInr: 10_000 };
const fleet = new Map(Array.from({ length: 12 }, (_, i) => shipAt(`s${i}`, `R${i}`, ['NSA', 'SIN', 'RTM'][Math.floor(i / 4)])).map((s) => [s.id, s]));
let spent = 0;
for (let p = 0; p < 6; p++) {
  const mine = [...fleet.values()].slice(p * 2, p * 2 + 2).map((s) => ({ ...candidatesFor(s)[0], avoidedInr: 1e5 }));
  const plan = projectPlans([ev('OPS_PLAN', { plan: { id: `P${p}`, ref: `OPS-${p}`, incidentId: 'one incident', incidentTitle: 'x', createdAt: T0 + p * H, budgetInr: lim.perIncidentInr, actions: mine, exceptions: [], resources: [] } }, T0 + p * H)])[0];
  const d = decisionEvents(plan, mine.map((m) => m.id), fleet, [], 'ann', true, T0 + p * H, { limits: lim, earned: new Set(['PRIORITY_CUSTOMS' as const]) });
  for (const e of d.events) if (e.type === 'MITIGATION') (spent += e.costInr), fleet.set(e.shipmentId, { ...fleet.get(e.shipmentId)!, mitigations: [{ id: e.id, kind: e.kind, legSeq: e.legSeq, at: e.recordedAt }] });
}
ok('six plans on one incident in six hours each spend the whole budget for an incident, with nobody approving', spent === lim.perIncidentInr * 6 && worstDay(room(zero, 6000, 10_000)).moneyInr === null, `${spent}`);
ok('the shipments on record are what runs out', openMoves(fleet.values(), lim).moves === 0 && openMoves([shipAt('a', 'A', 'NSA')], lim).inr === 5000 && openMoves([shipAt('a', 'A', 'NSA')], { ...lim, perActionInr: 4999 }).moves === 0);
const cheap = candidatesFor({ ...shipAt('a', 'A', 'NSA'), legs: (['ocean', 'air', 'road'] as const).map((mode, i) => ({ seq: i + 1, mode, from: 'INNSA', to: 'BOM', partyId: 'MAEU', details: {}, milestones: [{ code: 'CUSTOMS_CLEARED' }, { code: 'DISCHARGED' }] })) } as unknown as ShipmentState);
ok('the cheapest move is the one the figure assumes, so a limit under it lets nothing through', Math.min(...cheap.map((c) => c.costInr)) === CHEAPEST_MOVE_INR && cheap.length === 5 && worstDay(room(zero, CHEAPEST_MOVE_INR - 1, 1e6)).moneyInr === 0);

// ---------- in words ----------
ok('a new limit says what it does to the worst day', changeLine(zero, booked(zero, 50_000, 2_00_000)) === 'The most all agents could spend alone in any 24 hours goes from ₹0 to ₹2,00,000.' && /stays at ₹0/.test(changeLine(zero, booked(zero, 5, 0))));
ok('and says plainly when it leaves no ceiling, or puts one back', /leaves no ceiling for a day: each ops room plan could spend up to ₹60,000/.test(changeLine(zero, room(zero, 15_000, 60_000))) && /becomes ₹0. Until now/.test(changeLine(room(zero, 15_000, 60_000), zero)) && /still has no ceiling.*now ₹60,000/.test(changeLine(room(zero, 15_000, 60_000), room(zero, 15_000, 30_000))));
const b = booked(zero, 50_000, 2_00_000);
ok('over an amount: yes with an example, or no with the most', askRule('one', b, 49_999).yes && /1 booking at ₹50,000/.test(askRule('one', b, 49_999).why) && !askRule('one', b, 50_000).yes && askRule('day', b, 1_99_999).yes && !askRule('day', b, 2_00_000).yes && askRule('day', room(b, 15_000, 60_000), 1e12).yes && !askRule('one', zero, 0).yes);
ok('a client is never written to alone, nor a disputed invoice approved, nor a limit changed, at any setting', [zero, full, talks].every((s) => !askRule('client', s).yes && !askRule('disputed', s).yes && !askRule('limits', s).yes));
ok('the freight audit’s own rule keeps a disputed invoice from going alone', mayGoAlone({ step: 'approve' } as Parameters<typeof mayGoAlone>[0], { status: 'Disputed', matches: [], usesCardsBy: [] } as unknown as Parameters<typeof mayGoAlone>[1], T0) !== null);
ok('a carrier is, only for kinds an admin let go alone, and only in the sandbox', !askRule('carrier', full).yes && askRule('carrier', talks).yes && /missing status/.test(askRule('carrier', talks).why) && !askRule('carrier', { ...talks, workspace: 'live' }).yes);
done();
