// Carriers' prices and agents' proposals as habits (#1413, slice 2): what is read, what is never read or offered, that a
// proposal that matters keeps its place, and that the agents' gate gives the same answers with and without any of it.
import { readdirSync, readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { sharedAt } from './_shared';
import { changesOrder, decisionCases, habitsOf, kindText, movesUp, offerFor, paidOver, planKey, settingsOf, type DecisionCase } from '../../src/kernel/habits';
import { agentCases, agentKey, agreedAt, bandOf, BID_CLOSE_H, DUE_SOON_D, keepsPlace, listedLast, priceCases, priceKey, type UrgencyCtx } from '../../src/kernel/habitmore';
import { answerHistory, planHistory, priceHistory, PRACTICE_AGREED, type AnswerPlanted, type Planted, type PricePlanted } from '../../src/kernel/habitpractice';
import { agentStandings, projectAgents, waitingFor, type BookedProposal } from '../../src/kernel/agents/book';
import { effectId, makeFacts, type AgentFacts, type Draft, type DutyModule } from '../../src/kernel/agents/contract';
import { aloneErrors, aloneNow, bookOf, decideEvents, guardAgents, limitsEvent, modeEvent, recordRun, type GateCtx } from '../../src/kernel/agents/gate';
import { DEFAULT_BARS } from '../../src/kernel/autonomy';
import type { InvoiceState } from '../../src/kernel/audit';
import type { ExceptionState, KernelEvent, ShipmentState } from '../../src/kernel/types';
import type { LeverKind } from '../../src/kernel/mitigate';

const H = 36e5;
const D = 24 * H;
const now = Date.UTC(2026, 11, 20, 6);
const flat = () => PRACTICE_AGREED;
const NAMES = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9', 'C10'];
const priceOf = (who: string, p: PricePlanted[], seed: number, live = false) => priceCases({ events: priceHistory(who, p, now, seed), agreed: flat, live });
const answersOf = (who: string, p: AnswerPlanted[], seed: number) => {
  const h = answerHistory(who, p, now, seed);
  return agentCases(projectAgents(h.events), { ships: h.ships, invoices: new Map() });
};

// ---- both tables again, with every kind of decision looked at together ----
const PEOPLE = Number(process.env.HABIT_PEOPLE) || 40;
const KINDS: LeverKind[] = ['PRIORITY_CUSTOMS', 'HOT_BOX', 'EXPRESS_ROAD'];
const DUTY: [string, string][] = [['intake.post', 'post'], ['intake.post', 'ask'], ['customs.readiness', 'chase'], ['finance.audit', 'approve']];
const size = (i: number) => 8 + (i % 9);
/** Everything one person decided: 30 kinds of move, 20 of price, 40 of proposal, and the 9 "any" kinds. `hit` plants some. */
const all = (seed: number, rate: number, hit: (area: string, i: number) => { n: number; rate: number } | null = () => null): DecisionCase[] => {
  const at = (area: string, i: number) => hit(area, i) ?? { n: size(i), rate };
  const plans: Planted[] = KINDS.flatMap((kind, a) => NAMES.map((clientId, b) => { const x = at('plan', a * 10 + b); return { kind, clientId, n: x.n, take: x.rate, put: 0 }; }));
  const prices: PricePlanted[] = [3, 12].flatMap((above, a) => NAMES.map((partyId, b) => { const x = at('price', a * 10 + b); return { partyId, n: x.n, above, counter: x.rate, award: (1 - x.rate) / 2 }; }));
  const answers: AnswerPlanted[] = DUTY.flatMap(([duty, action], a) => NAMES.map((clientId, b) => { const x = at('agent', a * 10 + b); return { duty, action, clientId, n: x.n, refuse: x.rate }; }));
  const h = planHistory('u', plans, now, seed);
  return [...decisionCases({ events: h.events, invoices: [], ships: h.ships }), ...priceOf('u', prices, seed + 1), ...answersOf('u', answers, seed + 2)].sort((x, y) => x.at - y.at || x.id.localeCompare(y.id));
};
const area = (key: string) => key.split('|')[0];
for (const [label, rate, limit] of [['even choices', 0.5, 0.05], ['60 to 40', 0.6, 0.05], ['70 to 30', 0.7, 1]] as const) {
  let people = 0;
  let moved = 0;
  const by: Record<string, number> = {};
  for (let s = 0; s < PEOPLE; s++) {
    const { ever: seen, down } = habitsOf('u', all(1000 + s * 7, rate), [], now, []);
    if (down.size) moved++;
    if (seen.size) people++;
    for (const k of seen) by[area(k)] = (by[area(k)] ?? 0) + 1;
  }
  console.log(`invented, ${label}: ${people} of ${PEOPLE} people ever shown one ${JSON.stringify(by)}`);
  console.log(`  of these, proposals ever moved down: ${moved} of ${PEOPLE} people`);
  ok(`${label}: at most 5% of people ever have proposals moved down`, moved <= Math.max(2, 0.05 * PEOPLE), `${moved} of ${PEOPLE}`);
  if (limit < 1) ok(`${label}, over 99 kinds of decision: at most 5% of people are ever shown a habit`, people <= Math.max(2, limit * PEOPLE), `${people} of ${PEOPLE}`);
}
for (const n of [8, 12, 16, 24]) {
  const found: Record<string, number> = { plan: 0, price: 0, agent: 0 };
  let extra = 0;
  let down = 0;
  let quiet = 0; // refusals listed on the page only
  let slipped = 0;
  const PUT: Record<string, number[]> = { plan: [3, 14], price: [4, 15], agent: [6, 27] };
  const keyOf = (a: string, i: number) => (a === 'plan' ? planKey(KINDS[Math.floor(i / 10)], NAMES[i % 10]) : a === 'price' ? priceKey(i < 10 ? 'some' : 'much', NAMES[i % 10]) : agentKey({ duty: DUTY[Math.floor(i / 10)][0], action: DUTY[Math.floor(i / 10)][1] } as never, NAMES[i % 10]));
  const planted = new Set(Object.entries(PUT).flatMap(([a, is]) => is.map((i) => keyOf(a, i))));
  for (let s = 0; s < PEOPLE; s++) {
    const h = habitsOf('u', all(5000 + s * 7, 0.4, (a, i) => (PUT[a].includes(i) ? { n, rate: 0.93 } : null)), [], now, []);
    down += h.patterns.filter((p) => planted.has(p.key) && p.choice === 'refuse' && changesOrder(p)).length;
    for (const p of h.patterns)
      if (p.choice === 'refuse' && !p.firm) {
        quiet++;
        if (offerFor(h, p.key, 'agree', [])?.why === 'learned') slipped++;
      }
    for (const p of h.patterns) planted.has(p.key) ? found[area(p.key)]++ : extra++;
  }
  const pct = (k: string) => `${Math.round((100 * found[k]) / (2 * PEOPLE))}%`;
  console.log(`planted habits followed 93% of the time, ${n} decisions each: moves ${pct('plan')}, countering a price ${pct('price')}, refusing a proposal ${pct('agent')}; of those refusals, moved down ${Math.round((100 * down) / (2 * PEOPLE))}%; invented beside them ${extra}`);
  ok(`at ${n} decisions a refusal below the higher bar moves nothing by itself`, !slipped, `${slipped} of ${quiet}`);
  if (n === 16) ok('and some are below it, so that says something', quiet > 0, String(quiet));
  if (n === 24) ok('with 24 decisions most planted habits of each area are found', ['plan', 'price', 'agent'].every((k) => found[k] / (2 * PEOPLE) > 0.6), JSON.stringify(found));
  ok(`at ${n} decisions few of those shown are invented`, extra <= Math.max(1, 0.05 * (Object.values(found).reduce((a, b) => a + b, 0) + extra)), String(extra));
}

// ---- prices ----
ok('bands are fixed: at the rate none, up to 5% some, above 5% much', bandOf(100000, 100000) === null && bandOf(90000, 100000) === null && bandOf(105000, 100000) === 'some' && bandOf(105100, 100000) === 'much');
const one = (counter: number, award: number): PricePlanted[] => [{ partyId: 'TCI', n: 20, above: 8, counter, award }];
const kp = priceKey('much', 'TCI');
const c1 = priceOf('u', one(1, 0), 1);
const up = offerFor(habitsOf('u', c1, [], now), kp, 'pass', c1);
ok('someone who always asks for a better price is offered that first', up?.why === 'learned' && up.choice === 'counter' && movesUp(up.choice));
const c2 = priceOf('u', one(0, 1), 2);
const paid = offerFor(habitsOf('u', c2, [], now), kp, 'pass', c2);
ok('someone who awards above the agreed rate is told what it cost, and awarding never moves up', paid?.why === 'learned' && paid.choice === 'award' && !movesUp(paid.choice) && paidOver(paid.pattern) === paid.pattern.k * 8000, JSON.stringify(paid && { ...paid, pattern: undefined }));
const five = c2.filter((c) => c.key === kp).slice(-5);
ok('nobody is asked whether to award first, and no setting makes it so', habitsOf('u', five, [], now).runs.has(kp) && offerFor(habitsOf('u', five, [], now), kp, 'pass', five) === null
  && offerFor(habitsOf('u', c2, settingsOf([{ type: 'HABIT_SET', key: kp, state: 'first', choice: 'award', actor: 'u', recordedAt: now - 1 } as unknown as KernelEvent], 'u'), now), kp, 'pass', c2) === null);
ok('passing a dear bid over is never called a habit', !habitsOf('u', priceOf('u', one(0, 0), 3), [], now).patterns.length);
const live = priceOf('u', one(1, 0), 1, true);
ok('in Live a counter-offer is never read, nor guessed from a cheaper award', live.length > 0 && live.every((c) => c.choice !== 'counter') && live.every((c) => c.choice === 'pass'));
ok('in Live an award above the rate is read', priceOf('u', one(0, 1), 2, true).filter((c) => c.key === kp).every((c) => c.choice === 'award' && c.overInr === 8000));
ok('an offer still open, a carrier with no agreed rate and an award by an agent are left out', !priceCases({ events: priceHistory('u', one(0, 1), now, 2).filter((e) => e.type !== 'SPOT_AWARDED'), agreed: flat, live: false }).length
  && !priceCases({ events: priceHistory('u', one(0, 1), now, 2), agreed: () => null, live: false }).length
  && !priceCases({ events: priceHistory('desk:carrier.booking', one(0, 1), now, 2), agreed: flat, live: false }).length);
{
  // the agreed rate is the one in force that day: a card published since is not read back
  const T = now - 20 * D;
  const v = (version: number, rate: number, publishedAt: number, publishedBy = 'admin') => ({ id: 'rc:TCI:BHW:GGN', version, partyId: 'TCI', from: 'BHW', to: 'GGN', mode: 'road', ccy: 'INR', basis: 'trip', base: { '*': rate }, charges: [], validFrom: now - 300 * D, validTo: now + 300 * D, publishedBy, publishedAt });
  const load = { id: 'L1', ref: 'LD-1', clientId: 'KES', laneId: 'DOM_FTL_N', orderIds: [], weightKg: 9000, volumeCbm: 30, startAt: now, equipment: { mode: 'road', type: '32 ft MXL (15 t)', count: 1 }, legs: [{ seq: 1, mode: 'road', from: 'BHW', to: 'GGN', tenders: [] }] };
  const card = (...vs: ReturnType<typeof v>[]) => new Map([['rc:TCI:BHW:GGN', { ...vs[vs.length - 1], history: [], versions: vs }]]);
  const at = (cards: ReturnType<typeof card>, isLive: boolean, t = T) => agreedAt(new Map([['L1', load]]) as never, { rateCards: cards as never, evidence: { diesel: new Map() }, now, live: isLive })({ loadId: 'L1', legSeq: 1 }, 'TCI', t);
  const both = card(v(1, 50000, now - 100 * D), v(2, 90000, now - 5 * D));
  ok('the agreed rate is the one on record that day', at(both, true) === 50000 && at(both, true, now - D) === 90000 && at(card(v(1, 50000, now - D)), true) === null, `${at(both, true)} ${at(both, true, now - D)}`);
  ok('in Live a sample card is not an agreed rate', at(card(v(1, 50000, now - 100 * D, 'system')), true) === null && at(card(v(1, 50000, now - 100 * D, 'system')), false) === 50000);
}

// ---- agents' proposals ----
const refuses: AnswerPlanted[] = [{ duty: 'intake.post', action: 'post', clientId: 'KES', n: 20, refuse: 1 }];
const ka = agentKey({ duty: 'intake.post', action: 'post' } as never, 'KES');
const c3 = answersOf('u', refuses, 4);
const hr = habitsOf('u', c3, [], now);
ok('refusing one kind of proposal is read, by client, and named in words', offerFor(hr, ka, 'agree', c3)?.choice === 'refuse' && /Post what a message says.*Intake desk.*Kestrel/.test(kindText(ka)), kindText(ka));
ok('agreeing every time is never a habit: it is what comes first already', !habitsOf('u', answersOf('u', [{ ...refuses[0], refuse: 0 }], 4), [], now).patterns.length);
{
  const h = answerHistory('u', refuses, now, 4);
  const shadow = h.events.map((e) => (e.type === 'AGENT_PROPOSED' ? { ...e, shadow: true } : e));
  ok('a proposal in shadow mode is never read', !agentCases(projectAgents(shadow), { ships: h.ships, invoices: new Map() }).length);
}

// ---- a habit of refusing never hides the one that matters ----
const mk = (id: string, kind: string, x: Partial<BookedProposal> & { shipmentId?: string } = {}): BookedProposal => ({ id, duty: 'finance.audit', action: 'approve', target: { kind, id, ref: id, ...(x.shipmentId ? { shipmentId: x.shipmentId } : {}) }, params: {}, status: 'waiting', shadow: false, at: now, ...x }) as unknown as BookedProposal;
const inv = (id: string, dueInDays: number, shipmentId = 'calm') => [id, { id, partyId: 'TCI', date: now - (30 - dueInDays) * D, matches: [{ shipmentId }] }] as unknown as [string, InvoiceState];
const ctx: UrgencyCtx = {
  now,
  ships: new Map(['calm', 'trouble', 'closed'].map((id) => [id, { id, plan: { clientId: 'KES' } } as unknown as ShipmentState])),
  invoices: new Map([inv('late', -2), inv('soon', DUE_SOON_D - 1), inv('far1', 20), inv('far2', 21), inv('far3', 22), inv('tied', 25, 'trouble')]),
  exceptions: [{ id: 'x1', shipmentId: 'trouble', state: 'acknowledged' }, { id: 'x2', shipmentId: 'closed', state: 'resolved' }] as unknown as ExceptionState[],
  offers: new Map([['near', { closesAt: now + (BID_CLOSE_H - 1) * H }], ['wide', { closesAt: now + 5 * D }]]),
  terms: {},
};
const why = (p: BookedProposal) => keepsPlace(p, ctx);
const bid = (id: string, offerId: string) => mk(id, 'bid', { duty: 'carrier.negotiate', action: 'negotiate', params: { subject: { kind: 'spot', offerId, partyId: 'TCI' } } } as never);
ok('a bill due soon or late keeps its place; one due later can wait', /past its due date/.test(why(mk('late', 'invoice'))!) && /due soon/.test(why(mk('soon', 'invoice'))!) && why(mk('far1', 'invoice')) === null);
ok('one tied to an open exception keeps its place, a resolved one does not hold it', /open exception/.test(why(mk('tied', 'invoice'))!) && /open exception/.test(why(mk('i1', 'intake', { shipmentId: 'trouble' }))!) && why(mk('i2', 'intake', { shipmentId: 'closed' })) === null && /open exception/.test(why(mk('x', 'exception'))!));
ok('a bid that closes soon keeps its place', /closes soon/.test(why(bid('b1', 'near'))!) && why(bid('b2', 'wide')) === null);
ok('money owed back keeps its place, so refusing disputes never makes overpaying easier', ['dispute', 'question', 'counter', 'settle', 'chase', 'follow', 'accept'].every((action) => /money owed back/.test(why(mk('far1', 'invoice', { action } as never))!)));
ok('not knowing how urgent it is keeps it in place', ['document', 'plan', 'stock', 'load', 'shipment'].every((k) => /not known/.test(why(mk('q', k))!)) && /not known/.test(why(bid('b3', 'gone'))!) && /not known/.test(why(mk('nobody', 'invoice'))!) && /not known/.test(why(mk('i3', 'intake'))!));
{
  // all of one kind this person always refuses; the urgent ones stand first, third and last but one
  const list = ['late', 'far1', 'tied', 'far2', 'soon', 'far3'].map((id) => mk(id, 'invoice'));
  const other = bid('b2', 'wide');
  const full = [...list.slice(0, 2), ...list.slice(2), other];
  const last = new Set(list.map((p) => p.id)); // even if every one of them were asked to go last
  const out = listedLast(full, last, (p) => !!why(p)).map((p) => p.id);
  ok('the ones that matter stay exactly where they were', ['late', 'tied', 'soon'].every((id) => out.indexOf(id) === full.findIndex((p) => p.id === id)), out.join());
  ok('the others go after what can wait, in their own order', out.join() === 'late,b2,tied,far1,soon,far2,far3', out.join());
  ok('none is lost or shown twice', out.length === full.length && new Set(out).size === full.length);
  ok('with nothing to move the order is untouched', listedLast(full, new Set(), (p) => !!why(p)).every((p, i) => p === full[i]));
}

// ---- the agents' gate reads none of it ----
{
  const T0 = Date.UTC(2026, 11, 1);
  const recv = (id: string, at: number) => ({ id: `r${id}`, aggregateId: id, shipmentId: 'S1', type: 'INVOICE_RECEIVED', invoice: { id, partyId: 'TCI', number: id, date: at, ccy: 'INR', total: 1000, lines: [{ n: 1, code: 'TAX', description: 'GST', ref: '', amount: 1000 }] }, occurredAt: at, recordedAt: at, source: 'manual', actor: 'x' }) as unknown as KernelEvent;
  const mod: DutyModule = {
    id: 'finance.audit',
    propose: (f: AgentFacts) => f.events.filter((e) => e.type === 'INVOICE_RECEIVED' && !f.events.some((o) => o.type === 'INVOICE_APPROVED' && o.invoiceId === (e as unknown as { invoice: { id: string } }).invoice.id)).map((e): Draft => { const id = (e as unknown as { invoice: { id: string } }).invoice.id; return { action: 'approve', target: { kind: 'invoice', id, ref: id }, key: 'v1', title: id, reason: 'r', evidence: [{ text: 't', source: id }], moneyInr: 1000, contacts: 'none' }; }),
    effects: (p, _f, by) => [{ id: effectId(p), aggregateId: p.target.id, shipmentId: 'S1', type: 'INVOICE_APPROVED', invoiceId: p.target.id, amount: 1000, occurredAt: by.at, recordedAt: by.at, source: 'manual', actor: by.actor } as unknown as KernelEvent],
    compare: () => null,
    outcome: (_p, f, at) => (f.events.some((e) => e.recordedAt > at + H) ? { good: true, why: 'No credit note followed.' } : null),
  };
  const mods = { 'finance.audit': mod };
  /** The same weeks of work, with the person's settings and refusals of another kind in the log or not. */
  const run = (withHabits: boolean) => {
    const log: KernelEvent[] = [sharedAt(T0)];
    let t = T0 + H;
    const c = (): GateCtx => ({ facts: makeFacts({ events: [...log], shipments: new Map(), exceptions: [], staging: [], incidents: [], workspace: 'sandbox' }), role: 'admin', me: 'admin', now: t, runner: 'page' });
    const put = (evs: KernelEvent[]) => (guardAgents(evs, mods, c()), log.push(...evs));
    const habit = (state: string, choice?: string) => withHabits && log.push({ id: `h${log.length}`, type: 'HABIT_SET', key: agentKey({ duty: 'finance.audit', action: 'approve' } as never), state, ...(choice ? { choice } : {}), actor: 'admin', aggregateId: 'h', shipmentId: 'h', occurredAt: t, recordedAt: t, source: 'manual' } as unknown as KernelEvent);
    put([modeEvent('finance.audit', 'propose', c())]);
    const n = 16;
    for (let i = 0; i < n; i++) {
      t += 26 * H;
      log.push(recv(`I${i}`, t));
      const made = recordRun(mods, c());
      if (made.length) put(made);
      const p = waitingFor(bookOf(c().facts))[0];
      habit(i % 2 ? 'first' : 'off', i % 2 ? 'refuse' : undefined);
      put(decideEvents(p.id, 'approved', undefined, mods, c()));
    }
    t += 26 * H;
    put([modeEvent('finance.audit', 'alone', c())]);
    put([limitsEvent('finance.audit', { perDay: 5, perActionInr: 5000, perDayInr: 20000 }, c())]);
    log.push(recv('LAST', t));
    habit('first', 'refuse');
    put(recordRun(mods, c()));
    const g = c();
    const b = bookOf(g.facts);
    return JSON.stringify({ alone: aloneNow(mods, g).map((p) => p.id), errors: waitingFor(b).map((p) => aloneErrors(p, g)), standing: agentStandings(b, 'finance.audit', DEFAULT_BARS).filter((s) => s.action === 'approve'), proposals: [...b.proposals.values()], limits: b.limits, modes: b.modes });
  };
  const without = run(false);
  ok('what the gate allows, and what an agent has earned, is the same with and without habits', without === run(true), without.slice(0, 200));
  ok('and in that log the agent had earned something, so the comparison means something', JSON.parse(without).alone.length === 1, without.slice(0, 300));
  const reads = [...readdirSync('src/kernel/agents').map((f) => `src/kernel/agents/${f}`), 'src/kernel/autonomy.ts', 'src/kernel/overrides.ts', 'src/kernel/ops.ts', 'src/kernel/sharedlimit.ts'].filter((f) => f.endsWith('.ts') && /habit|HABIT_SET/i.test(readFileSync(f, 'utf8')));
  ok('no file of the agents, their limits or what they earn mentions a habit', !reads.length, reads.join());
}
done();
