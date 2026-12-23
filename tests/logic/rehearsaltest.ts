// Rehearsals (#1188): the verdict is only "better" when the whole range is, thin history or a plan the twin cannot try gets
// words and no number, and nothing the twin has not shown better is done alone, whatever a document says.
import { ok, done } from './_ok';
import { besideOther, cannot, dueOf, FRESH_MS, rehearsalWaits, rehearse, type Rehearsal, type Trial } from '../../src/kernel/agents/rehearse';
import { bookingEvents, bookingTrial, draftBooking, guardBooking, proposeBooking, trialKey, type BookingCtx } from '../../src/kernel/bookingagent';
import { DUTIES, DUTY_IDS, needsTwin, notTried } from '../../src/kernel/agents/registry';
import { aloneErrors, bookOf, guardAgents, limitsEvent, modeEvent, recordRun, trialsNow, type GateCtx } from '../../src/kernel/agents/gate';
import { effectId, makeFacts, type Draft, type DutyModule } from '../../src/kernel/agents/contract';
import { existingStatus } from '../../src/kernel/agents/figures';
import { projectOrders, scorecards } from '../../src/kernel/orders';
import { projectAudit } from '../../src/kernel/audit';
import { sampleSeed } from '../../src/kernel/samplecards';
import { SITUATIONS } from '../../src/kernel/academy';
import '../../src/kernel/lessons';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';
import { runTask } from '../../src/kernel/workers';
import { H } from '../../src/kernel/ids';
import type { StepModel } from '../../src/kernel/twin';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const NOW = Date.UTC(2026, 11, 21, 6);
const seed = sampleSeed({ workspace: 'sandbox', now: NOW - H, cards: new Map(), dieselWeeks: new Set(), has: () => false });
const sit = SITUATIONS['booking-load']({ learner: 'u1', lessonId: 'x', attempt: 1, now: NOW - H });
const events = [...seed, ...sit.events].sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1));
const none = new Map<string, ShipmentState>();
const base = (extra: KernelEvent[] = [], o: Partial<BookingCtx> = {}): BookingCtx => {
  const evs = [...events, ...extra];
  const ord = projectOrders(evs, none, NOW);
  const audit = projectAudit(evs, none, ord.loads, undefined, true);
  return { events: evs, loads: ord.loads, shipments: none, cards: scorecards([], ord.tenders), rateCards: audit.cards, evidence: audit.evidence, blocked: new Set<string>(), workspace: 'sandbox', role: 'contributor', me: 'u1', now: NOW, ...o };
};
const c0 = base();
const load = c0.loads.get(String(sit.facts.loadId))!;
const d = draftBooking(load, c0)!;
const trial = bookingTrial(load, d, NOW)!;
const ship = trial.ships[0];

/** a history where every step of every mode adds hours drawn around `mean`, seen `n` times */
const model = (mean: number, sd: number, n = 200, only?: Record<string, number>): StepModel => {
  const list = (m: number) => Float32Array.from({ length: n }, (_, i) => m + sd * (((i * 37) % n) / (n - 1) - 0.5) * 2);
  const added = new Map<string, Float32Array>();
  for (const l of ship.legs) for (const m of l.milestones) {
    added.set(`${l.mode}|${m.code}`, list(mean));
    added.set(`${l.mode}|${m.code}|handover`, list(mean));
    for (const [party, x] of Object.entries(only ?? {})) added.set(`${l.mode}|${m.code}|${m.locationId}|${party}`, list(x));
  }
  return { added, miss: new Map(), absorb: new Map(), fittedAt: NOW, observations: n, spread: 1 };
};
const room = (d.requiredAt - ship.plannedEta) / H;

// ---------- a booking beside leaving the load without a carrier ----------
const good = rehearse(model(0, 2), trial, NOW);
ok('a booking that would be in time is better than leaving the load', good.verdict === 'better' && good.onTime!.lo > 0.9 && good.without === null, JSON.stringify(good));
ok('it says what doing nothing means, and how many runs', /does not move/.test(good.why) && good.runs === 4000 && good.at === NOW);
const hopeless = rehearse(model(room + 20, 2), trial, NOW);
ok('a booking that would miss the date is not called better, and says so', hopeless.verdict === 'unclear' && /not clearly more often than not/.test(hopeless.why) && hopeless.onTime!.hi < 0.2, hopeless.why);
ok('the same trial gives the same answer, here and through the worker pool', JSON.stringify(rehearse(model(0, 2), trial, NOW)) === JSON.stringify(good) && JSON.stringify((await runTask('rehearse', model(0, 2), [trial], NOW, []))[0]) === JSON.stringify(good));
const thinB = rehearse(model(room / ship.legs[0].milestones.length, 30, 10), trial, NOW).onTime!, wideB = rehearse(model(room / ship.legs[0].milestones.length, 30, 1000), trial, NOW).onTime!;
ok('thin history gives a wider range than a long one', thinB.hi - thinB.lo > wideB.hi - wideB.lo, JSON.stringify([thinB, wideB]));
ok('beside the next carrier with the same record, no difference is claimed', !!good.other && /No clear difference/.test(besideOther(good)));
const [a, b] = d.legs[0].options.map((o) => o.partyId);
const beside = rehearse(model(0, 2, 200, { [a]: 0, [b]: room + 20 }), trial, NOW);
ok('beside a carrier that runs late, it says by how much', /more likely to arrive in time than/.test(besideOther(beside)) && beside.other!.change.lo > 0.5, besideOther(beside));

// ---------- too little history: words, no number ----------
for (const [what, m] of [['no history', null], ['a kind of step seen fewer than 8 times', model(0, 2, 5)]] as const) {
  const r = rehearse(m, trial, NOW);
  ok(`${what}: it says it was not tried and gives no figure`, r.verdict === 'cannot' && /too little/.test(r.why) && !r.onTime && r.runs === 0, r.why);
}

// ---------- moves on a shipment that would run anyway ----------
const road = ship.legs.find((l) => l.mode === 'road')!;
const lever = (kind: 'EXPRESS_ROAD' | 'HOT_BOX'): Trial => ({ key: kind, ships: [ship], levers: { [ship.id]: [{ kind, legSeq: road.seq }] }, instead: 'same', due: { [ship.id]: dueOf(ship) }, nothing: 'It runs as planned.' });
const fast = rehearse(model(6, 4), lever('EXPRESS_ROAD'), NOW);
ok('a move that cuts lateness beats doing nothing, with the change and its range', fast.verdict === 'better' && fast.hoursLate!.hi < 0 && fast.without!.mid < fast.onTime!.mid, fast.why);
const idle = rehearse(model(6, 4), lever('HOT_BOX'), NOW);
ok('a move that changes nothing is not called better', idle.verdict === 'unclear' && idle.hoursLate!.mid === 0 && /beyond the noise/.test(idle.why), idle.why);
const early = rehearse(model(-6, 1), lever('EXPRESS_ROAD'), NOW);
ok('nor is one on a shipment that would be in time anyway', early.verdict === 'unclear', early.why);
const slower: ShipmentState = { ...ship, legs: ship.legs.map((l) => ({ ...l, partyId: 'SLOW' })) };
const swap = (plan: ShipmentState, instead: ShipmentState): Trial => ({ key: 'swap', ships: [plan], instead: [instead], due: { [ship.id]: dueOf(ship) }, nothing: 'It stays with its carrier.' });
const M2 = model(1, 3, 200, { SLOW: 12 });
ok('a plan that changes the carrier is set beside the one it has, both ways round', rehearse(M2, swap(ship, slower), NOW).verdict === 'better' && rehearse(M2, swap(slower, ship), NOW).verdict === 'worse');

// ---------- booking alone ----------
const limit = { id: 'lim', aggregateId: '_booking', shipmentId: '_booking', type: 'AGENT_BOOKING_LIMITS_SET', perBookingInr: 1e8, perDayInr: 1e8, occurredAt: NOW - H, recordedAt: NOW - H, source: 'manual', actor: 'boss' } as KernelEvent;
const alone = (r?: Rehearsal) => {
  const c = base([limit], { rehearsed: (x) => (r && trialKey(x) === trial.key ? r : undefined) });
  const e = proposeBooking(d, c);
  let refused = '';
  try {
    bookingEvents(e.proposal.id, { alone: true }, { ...c, events: [...c.events, e] });
  } catch (x) {
    refused = (x as Error).message;
  }
  return { e, c, refused };
};
ok('a booking the twin shows no better is not booked alone, and the proposal says why', /not clearly more often than not/.test(alone(hopeless).refused) && alone(hopeless).e.proposal.waits.some((w) => w === hopeless.why));
ok('nor is one it could not try, or never tried, or tried over an hour ago', /too little/.test(alone(rehearse(null, trial, NOW)).refused) && /not been tried/.test(alone().refused) && /not been tried/.test(alone({ ...good, at: NOW - FRESH_MS - 1 }).refused));
ok('the result is kept on the proposal', alone(good).e.proposal.rehearsal?.verdict === 'better' && !alone(good).e.proposal.waits.some((w) => /twin/i.test(w)));
const forged = { ...alone(hopeless).e, proposal: { ...alone(hopeless).e.proposal, rehearsal: good, waits: [] } } as KernelEvent;
let stop = '';
try {
  guardBooking([forged], alone(hopeless).c);
} catch (x) {
  stop = (x as Error).message;
}
ok('a proposal that brings its own result is refused by the kernel', /does not match/.test(stop), stop);

// ---------- the contract's duties ----------
ok('every action of every duty either has a trial to run or a sentence for why not', DUTY_IDS.every((id) => Object.keys(DUTIES[id].actions).every((x) => /^Not tried in the twin/.test(notTried(id, x)))));
ok('posting a document is said to be a record, not something to simulate', /already happened/.test(notTried('intake.post', 'post')) && !needsTwin(DUTIES['intake.post'].actions.post));
const saved = DUTIES['finance.audit'].actions.approve;
DUTIES['finance.audit'].actions.approve = { ...saved, effects: ['TENDER_SENT'] }; // a stand-in that changes a move
try {
  const draft: Draft = { action: 'approve', target: { kind: 'load', id: 'L1', ref: 'L1' }, key: 'v1', title: 'Move L1', reason: 'It is late.', evidence: [{ text: 'Late', source: 'L1' }], moneyInr: 10, contacts: 'none' };
  const duty = (t?: DutyModule['trial']): DutyModule => ({ id: 'finance.audit', propose: () => [draft], effects: (p, _f, by) => [{ id: effectId(p), aggregateId: 'L1', shipmentId: 'L1', type: 'TENDER_SENT', occurredAt: by.at, recordedAt: by.at, source: 'manual', actor: by.actor } as unknown as KernelEvent], compare: () => null, outcome: () => null, ...(t ? { trial: t } : {}) });
  const ctx = (evs: KernelEvent[], rehearsed?: GateCtx['rehearsed']): GateCtx => ({ facts: makeFacts({ events: evs, shipments: none, exceptions: [], staging: [], incidents: [], workspace: 'sandbox' }), role: 'admin', me: 'boss', now: NOW, runner: 'page', rehearsed });
  const set = [modeEvent('finance.audit', 'alone', { ...ctx([]), now: NOW - H }), limitsEvent('finance.audit', { perDay: 9, perActionInr: 99, perDayInr: 99 }, { ...ctx([]), now: NOW - H })];
  const mods = (t?: DutyModule['trial']) => ({ 'finance.audit': duty(t) });
  const [t1] = trialsNow(mods(() => trial), ctx(set));
  ok('a new proposal that changes a move is handed over to be tried', 'ships' in t1.trial && trialsNow(mods(() => trial), ctx(set, new Map([[t1.id, good]]))).length === 0);
  const [t2] = trialsNow(mods(), ctx(set)), [t3] = trialsNow(mods(() => 'Not tried in the twin: the order has no date.'), ctx(set));
  ok('a desk with no trial, or a reason it cannot, gives a sentence', 'verdict' in t2.trial && /has not said how/.test(t2.trial.why) && 'verdict' in t3.trial && /no date/.test(t3.trial.why));
  const c = ctx(set, new Map([[t1.id, good]]));
  const made = recordRun(mods(() => trial), c);
  const twinSays = (r?: Rehearsal) => {
    const cc = ctx([...set, ...made], r ? new Map([[t1.id, r]]) : undefined);
    return aloneErrors(bookOf(cc.facts).proposals.get(t1.id)!, cc).filter((x) => /twin/i.test(x));
  };
  ok('the result goes on the proposal, and only "better" lets the rest of the gate decide', made[0].type === 'AGENT_PROPOSED' && made[0].proposals[0].rehearsal === good && twinSays(good).length === 0 && twinSays(idle).length === 1 && twinSays().length === 1 && twinSays(cannot('Not tried in the twin.', '', NOW)).length === 1);
  let no = '';
  try {
    guardAgents(made, mods(() => trial), ctx(set, new Map([[t1.id, idle]])));
  } catch (x) {
    no = (x as Error).message;
  }
  ok('the gate refuses a run whose result is not the one this kernel worked out', /Refused/.test(no));
} finally {
  DUTIES['finance.audit'].actions.approve = saved;
}
const shown = existingStatus('twin.rehearse', { events: [alone(good).e, alone(hopeless).e, alone().e] as KernelEvent[], plans: [], reviews: [] }, NOW);
ok('the control room counts what was tried and how much was better', shown.facts === '2 tried' && /1 better/.test(shown.how), shown.how);
ok('a result never reads as a promise', /more than 99% of runs/.test(good.why) && !/100%/.test(good.why), good.why);
ok('the wait is one sentence', rehearsalWaits(idle, NOW).join() === idle.why && rehearsalWaits(good, NOW).length === 0);
ok('the figure has one definition, which says what the range leaves out', /cannot cover/.test(OTHER_DEFINITIONS.rehearsal.definition));
done();
