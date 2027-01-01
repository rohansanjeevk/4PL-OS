// The daily limit every agent acting alone shares (#1459). It is one more limit on top of each agent's own, so it can only make the
// rules stricter; nothing that spends goes alone until an admin sets it; and two agents cannot both use the last of it. Every order of
// small steps is searched, and the three real gates are run together on one log whose writes come back late, as in the app.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ok, done } from './_ok';
import { sharedAt } from './_shared';
import { aloneErrors, aloneNow, decideEvents, doneEvents, bookOf, guardAgents, limitsEvent, modeEvent, recordRun, type GateCtx } from '../../src/kernel/agents/gate';
import { limitErrors, projectAgents } from '../../src/kernel/agents/book';
import { effectId, makeFacts, type Draft, type DutyModule } from '../../src/kernel/agents/contract';
import { mayWriteAlone, SPENDS } from '../../src/kernel/agents/registry';
import { aloneErrors as bookingErrors, autopilotWaits, bookingEvents, draftBooking, guardAutopilot, guardBooking, projectBookings, proposeBooking, type BookingCtx } from '../../src/kernel/bookingagent';
import { decisionEvents, guardRoom, projectLimits, projectPlans, spentAlone, withinLimits, type Limits } from '../../src/kernel/ops';
import { candidatesFor, type LeverKind } from '../../src/kernel/mitigate';
import { projectOrders, scorecards, tenderEvent } from '../../src/kernel/orders';
import { projectAudit } from '../../src/kernel/audit';
import { sampleSeed } from '../../src/kernel/samplecards';
import { SITUATIONS } from '../../src/kernel/academy';
import '../../src/kernel/lessons';
import { ADMIN_ONLY, ADMIN_ONLY_AWAITING_DB, allows, refused } from '../../src/kernel/roles';
import { changeLine, settingsOf, worstDay } from '../../src/kernel/exposure';
import { guardShared, SHARED_ON_LIVE, sharedChanges, sharedOn, sharedLeft, sharedLimit, sharedParts, sharedSpent, sharedWaits } from '../../src/kernel/sharedlimit';
import type { Rehearsal } from '../../src/kernel/agents/rehearse';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';
import { H, rng } from '../../src/kernel/ids';

const said = (f: () => unknown) => { try { f(); return ''; } catch (e) { return (e as Error).message; } };
const NOW = Date.UTC(2026, 11, 21, 6);
let serial = 0;
const ev = (type: string, body: object, at = NOW, actor = 'boss') => ({ id: `${type}${at}_${serial++}`, aggregateId: 'x', shipmentId: '_x', type, occurredAt: at, recordedAt: at, source: 'manual', actor, ...body }) as unknown as KernelEvent;
const D = 'finance.audit' as const;
// one step done alone by each kind of agent, as it stands in the log
const invoice = (inr: number, at: number, alone = true) => {
  const id = `AP${serial}`;
  return [ev('AGENT_PROPOSED', { duty: D, shadow: false, withdrawn: [], proposals: [{ id, duty: D, action: 'approve', target: { kind: 'invoice', id, ref: id }, evidence: [], moneyInr: inr, contacts: 'none' }] }, at, `desk:${D}`), ...(alone ? [] : [ev('AGENT_DECIDED', { proposalId: id, duty: D, decision: 'approved' }, at, 'ann')]), ev('AGENT_DONE', { proposalId: id, duty: D, action: 'approve', alone, moneyInr: inr, effects: [], limits: { perDay: 0, perActionInr: 0, perDayInr: 0 } }, at, alone ? `desk:${D}` : 'ann')];
};
const booking = (inr: number, at: number, alone = true) => {
  const id = `ABK${serial}`;
  const limits = { perBookingInr: 0, perDayInr: 0 };
  return [ev('AGENT_BOOKING_PROPOSED', { proposal: { id, agent: 'carrier', loadId: `L${id}`, loadRef: id, legs: [], totalInr: inr, waits: [], limits } }, at), ...(alone ? [] : [ev('AGENT_BOOKING_DECIDED', { proposalId: id, decision: 'approved', limits }, at, 'ann')]), ev('AGENT_BOOKING_MADE', { proposalId: id, loadId: `L${id}`, alone, costInr: inr, legs: [], limits }, at, alone ? 'system' : 'ann')];
};
const move = (inr: number, at: number, alone = true) => [{ ...ev('MITIGATION', { kind: 'HOT_BOX', legSeq: 1, costInr: inr, planId: 'P' }, at, alone ? 'system' : 'ann'), shipmentId: `s${serial}` } as KernelEvent];

// ---------- the setting ----------
ok('it starts at nothing', sharedLimit([]).perDayInr === 0 && sharedLeft([], NOW) === 0 && !sharedChanges([]).length);
ok('only an admin sets it, up or down', ADMIN_ONLY_AWAITING_DB.has('AGENT_SHARED_LIMIT_SET') !== ADMIN_ONLY.has('AGENT_SHARED_LIMIT_SET') && allows('admin', 'AGENT_SHARED_LIMIT_SET') && !allows('contributor', 'AGENT_SHARED_LIMIT_SET') && refused('contributor', { kind: 'event', event: sharedAt(NOW, 5) })?.type === 'AGENT_SHARED_LIMIT_SET' && !refused('admin', { kind: 'event', event: sharedAt(NOW, 5) }));
ok('no agent may write it', !mayWriteAlone('AGENT_SHARED_LIMIT_SET') && ['system', `desk:${D}`].every((a) => sharedLimit([sharedAt(NOW, 9e9, a)]).perDayInr === 0 && /by an admin/.test(said(() => guardShared([sharedAt(NOW, 9e9, a)], () => [], NOW, 'sandbox')))));
ok('it is an amount of zero or more, set on its own', [NaN, -1, Infinity, '9', null].every((v) => /zero or more/.test(said(() => guardShared([{ ...sharedAt(NOW), perDayInr: v } as KernelEvent], () => [], NOW, 'sandbox'))) && sharedLimit([{ ...sharedAt(NOW), perDayInr: v } as KernelEvent]).perDayInr === 0) && /on its own/.test(said(() => guardShared([sharedAt(NOW, 5), ...move(1, NOW)], () => [], NOW, 'sandbox'))) && !said(() => guardShared([sharedAt(NOW, 0)], () => [], NOW, 'sandbox')));
ok('the last setting holds, and each is kept with who made it', sharedLimit([sharedAt(NOW, 5), sharedAt(NOW + 1, 3, 'eve')]).perDayInr === 3 && sharedChanges([sharedAt(NOW, 5), sharedAt(NOW + 1, 3, 'eve')]).map((c) => `${c.by}:${c.perDayInr}`).join() === 'boss:5,eve:3');
// the live workspace has a shared limit only where the store checks it itself: the team database (#1464)
const live = (e: KernelEvent) => ({ ...e, ws: 'live' }) as KernelEvent;
ok('the switch is on, and only a store that checks the limit itself lets the live workspace have one', SHARED_ON_LIVE && sharedOn('sandbox', false) && sharedOn('live', true) && !sharedOn('live', false));
ok('where the store does not check it (the artifact), it cannot be set live, and one written past the page counts for nothing', /live workspace here/.test(said(() => guardShared([sharedAt(NOW, 5)], () => [], NOW, 'live'))) && /No limit shared/.test(said(() => guardShared(move(1, NOW), () => [live(sharedAt(NOW, 9e9))], NOW, 'live'))));
ok('with the database, an admin sets it in the live workspace', !said(() => guardShared([live(sharedAt(NOW, 5))], () => [], NOW, 'live', true)) && sharedLimit([live(sharedAt(NOW, 5))]).perDayInr === 5);
ok('with the switch on and no limit set, nothing spends money alone in the live workspace', /No limit shared/.test(said(() => guardShared(move(1, NOW), () => [], NOW, 'live', true))) && /No limit shared/.test(said(() => guardShared(move(1, NOW), () => [live(sharedAt(NOW - H, 0))], NOW, 'live', true))));
ok('with a limit set, a live step within it goes ahead, is stamped with its amount, and one past it is refused', guardShared(move(40, NOW), () => [live(sharedAt(NOW - H, 100))], NOW, 'live', true) === 40 && /would pass/.test(said(() => guardShared(move(101, NOW), () => [live(sharedAt(NOW - H, 100))], NOW, 'live', true))));

// ---------- what counts ----------
const day = [sharedAt(NOW - 40 * H, 100), ...invoice(10, NOW - 5 * H), ...booking(20, NOW - 4 * H), ...move(30, NOW - 3 * H)];
ok('it counts what each agent spent alone', JSON.stringify(sharedParts(day, NOW).map((p) => [p.name, p.inr])) === JSON.stringify([['Freight audit', 10], ['Carrier bookings', 20], ['Ops room', 30]]) && sharedLeft(day, NOW) === 40, JSON.stringify(sharedParts(day, NOW)));
ok('and nothing a person approved', sharedSpent([...day, ...invoice(500, NOW - H, false), ...booking(500, NOW - H, false), ...move(500, NOW - H, false)], NOW) === 60);
ok('each step leaves the count 24 hours after it was taken', sharedSpent(day, NOW + 19 * H) === 50 && sharedSpent(day, NOW + 20 * H) === 30 && sharedSpent(day, NOW + 21 * H) === 0);
ok('an amount that cannot be known leaves no room for anybody', !Number.isFinite(sharedSpent([...day, ev('OPS_PLAN_DECIDED', { planId: 'gone', approved: ['x'], auto: true }, NOW - H, 'system')], NOW)) && sharedLeft([...day, ev('OPS_PLAN_DECIDED', { planId: 'gone', approved: ['x'], auto: true }, NOW - H, 'system')], NOW) === 0);

// ---------- the last check, on every write ----------
const kinds: [string, (inr: number, at: number, alone?: boolean) => KernelEvent[]][] = [['an invoice', invoice], ['a booking', booking], ['a move', move]];
for (const [name, make] of kinds) {
  const g = (inr: number, log: KernelEvent[]) => said(() => guardShared(make(inr, NOW), () => log, NOW, 'sandbox'));
  ok(`${name} that fits what is left goes through, and one rupee more does not`, !g(40, day) && /spent ₹60 alone in the last 24 hours\. With this they would pass the ₹100/.test(g(41, day)), g(41, day));
  ok(`${name} is refused where no shared limit is set`, /No limit shared by all agents is set/.test(g(1, day.slice(1))) && /No limit shared/.test(g(1, [...day, sharedAt(NOW - 1, 0)])));
  ok(`${name} a person approved is not held back`, !said(() => guardShared(make(9e9, NOW, false), () => [], NOW, 'sandbox')));
  ok(`${name} dated in the past, to escape the 24 hours, is refused`, /present time/.test(said(() => guardShared(make(1, NOW - 30 * H), () => day, NOW, 'sandbox'))));
}
ok('steps in one document count together (#1396)', /would pass/.test(said(() => guardShared([...invoice(20, NOW), ...move(21, NOW)], () => day, NOW, 'sandbox'))) && !said(() => guardShared([...invoice(20, NOW), ...move(20, NOW)], () => day, NOW, 'sandbox')));
ok('a step that costs nothing needs no shared limit', !said(() => guardShared(invoice(0, NOW), () => [], NOW, 'sandbox')) && !sharedWaits(0, [], NOW).length && sharedWaits(1, [], NOW).length === 1);
const uncounted = [...SPENDS].filter((t) => t !== 'TENDER_SENT' && t !== 'MITIGATION');
ok('spending that no agent’s count covers is refused', uncounted.length > 0 && uncounted.every((t) => /not counted for any agent/.test(said(() => guardShared([ev(t, { rateInr: 1, amount: 1 }, NOW, 'system')], () => day, NOW, 'sandbox')))));
ok('writing again what is on record changes nothing', !said(() => guardShared([day.at(-1)!], () => day, NOW, 'sandbox')));

// ---------- the same moment ----------
// both read a log in which neither has spent; the second write finds the first among what is held, though it is not back yet
const held: KernelEvent[] = [];
const write = (doc: KernelEvent[]) => said(() => { guardShared(doc, () => [...day, ...held], NOW, 'sandbox'); held.push(...doc); });
const [first, second] = [booking(40, NOW), move(40, NOW)];
ok('two agents that write in the same moment cannot both use the last of it', sharedLeft(day, NOW) === 40 && write(first) === '' && /would pass the ₹100/.test(write(second)) && sharedSpent([...day, ...held], NOW) === 100);
const src = readFileSync(join(__dirname, '../../src/kernel/kernel.tsx'), 'utf8');
const put = src.slice(src.indexOf('const put = useCallback('), src.indexOf('const writeEvent = useCallback('));
const [check, hold, send] = [put.indexOf('guardShared(written, () => roomLog.current()'), put.indexOf('held.current = [...held.current, ...mine]'), put.indexOf('q.put(')];
ok('the kernel makes this check on every write, after the gates, and holds the write before anything is awaited', put.indexOf('guardRoom(') < check && put.indexOf('guardAutopilot(') < check && put.indexOf('guardBooking(') < check && check > 0 && check < hold && hold < send && !/\bawait\b/.test(put.slice(check, hold)));
ok('and every gate reads the one list of what is held', (src.match(/const extra = heldHere\(\);/g) ?? []).length === 3 && !/agentsWritten|bookingWritten|roomWritten/.test(src));

// ---------- every order of small steps ----------
const UNIT = 4000; // the cheapest move there is
let tried = 0,
  orders = 0,
  wrong = '';
const audits = (perDay: number, one: number, d: number) => [ev('AGENT_MODE_SET', { duty: D, mode: 'alone' }, NOW - 9 * H), ev('AGENT_LIMITS_SET', { duty: D, limits: { perDay, perActionInr: one, perDayInr: d } }, NOW - 9 * H)];
const empty = (log: KernelEvent[]) => ({ events: log, loads: new Map(), shipments: new Map(), now: NOW }) as unknown as Parameters<typeof bookingErrors>[2];
for (let shared = 0; shared <= 7; shared++)
  for (const [perDay, a1, a2] of [[0, 0, 0], [2, 1, 3], [3, 2, 3]])
    for (const [b1, b2] of [[0, 0], [1, 2], [2, 3]])
      for (const [m1, m2, m3] of [[0, 0, 0], [1, 1, 2], [2, 3, 3]]) {
        const room: Limits = { level: 2, perActionInr: m1 * UNIT, perIncidentInr: m2 * UNIT, perDayInr: m3 * UNIT };
        const set = [sharedAt(NOW - 10 * H, shared * UNIT), ...audits(perDay, a1 * UNIT, a2 * UNIT), ev('AGENT_BOOKING_LIMITS_SET', { perBookingInr: b1 * UNIT, perDayInr: b2 * UNIT }, NOW - 9 * H), ev('OPS_LIMITS_SET', room, NOW - 9 * H)];
        const seen = new Set<string>();
        let best = 0;
        const go = (n: number, spent: [number, number, number], log: KernelEvent[]) => {
          const key = `${n}:${spent}`;
          if (seen.has(key)) return;
          seen.add(key);
          orders++;
          best = Math.max(best, spent[0] + spent[1] + spent[2]);
          for (let c = 1; c <= 2; c++) {
            const inr = c * UNIT;
            const may = [
              () => !limitErrors(projectAgents(log), D, inr, NOW).length && !sharedWaits(inr, log, NOW).length,
              // "not earned" is the one reason that is no limit: the worst day assumes it is
              () => !bookingErrors({ loadId: 'n', totalInr: inr, legs: [], plannedDelivery: 0, requiredAt: 1 } as unknown as Parameters<typeof bookingErrors>[0], projectBookings(log), empty(log)).filter((x) => !/not earned/.test(x)).length,
              () => withinLimits({ actions: [{ id: 'a', kind: 'HOT_BOX', costInr: inr, avoidedInr: 1e9, uses: [] }], resources: [] } as unknown as Parameters<typeof withinLimits>[0], projectLimits(log), new Set<LeverKind>(['HOT_BOX']), spentAlone(log, NOW), sharedLeft(log, NOW)).length === 1,
            ];
            kinds.forEach(([, make], i) => {
              const step = make(inr, NOW - H);
              const yes = may[i]();
              // the gate's answer and the last check on the write must agree, wherever the shared limit is what decides
              const last = !said(() => guardShared(step.map((e) => ({ ...e, recordedAt: NOW })), () => log, NOW, 'sandbox'));
              if (yes && !last) wrong = `the gate let ${inr} through and the write did not`;
              if (yes) go(n + (i === 0 ? 1 : 0), spent.map((v, j) => (j === i ? v + c : v)) as [number, number, number], [...log, ...step]);
            });
          }
        };
        go(0, [0, 0, 0], set);
        tried++;
        const w = worstDay(settingsOf(set, 'sandbox'));
        if (w.moneyInr !== best * UNIT) wrong = `shared ${shared}, audit ${perDay}/${a1}/${a2}, bookings ${b1}/${b2}, room ${m1}/${m2}/${m3}: figure ${w.moneyInr / UNIT}, searched ${best}`;
        if (w.steps.reduce((x, s) => x + s.n * s.eachInr + s.lastInr, 0) !== w.moneyInr) wrong = `the steps do not reach the figure: ${JSON.stringify(w.steps)}`;
      }
ok(`the worst day equals the most that any order of steps by the three agents reaches (${tried} settings, ${orders} states)`, !wrong, wrong);

// ---------- it only makes the rules stricter ----------
const r = rng(1459);
const pick = (n: number) => Math.floor(r() * n);
let looser = '';
for (let i = 0; i < 300; i++) {
  const actions = Array.from({ length: 1 + pick(6) }, (_, n) => ({ id: `a${n}`, kind: 'HOT_BOX', costInr: pick(9) * 1000, avoidedInr: pick(12) * 1500, uses: [] }));
  const plan = { actions, resources: [] } as unknown as Parameters<typeof withinLimits>[0];
  const lim: Limits = { level: pick(3) as 0 | 1 | 2, perActionInr: pick(8) * 1000, perIncidentInr: pick(12) * 1000, perDayInr: pick(12) * 1000 };
  const [spent, left] = [pick(10) * 1000, pick(15) * 1000];
  const ids = withinLimits(plan, lim, new Set<LeverKind>(['HOT_BOX']), spent, left);
  const cost = actions.filter((a) => ids.includes(a.id)).reduce((n, a) => n + a.costInr, 0);
  if (cost > left || cost > Math.max(0, Math.min(lim.perIncidentInr, lim.perDayInr - spent)) || ids.some((id) => actions.find((a) => a.id === id)!.costInr > lim.perActionInr) || (lim.level < 2 && ids.length)) looser = JSON.stringify({ lim, spent, left, cost });
}
ok('no shared limit, however high, lets the ops room past its own', !looser, looser);
const big = { perDayInr: 1e9 };
const own = [...audits(1, 100, 100), ev('AGENT_BOOKING_LIMITS_SET', { perBookingInr: 100, perDayInr: 100 }, NOW - 9 * H), ev('OPS_LIMITS_SET', { level: 2, perActionInr: 5000, perIncidentInr: 5000, perDayInr: 5000 }, NOW - 9 * H)];
ok('and a high one adds nothing to the worst day', worstDay(settingsOf([sharedAt(NOW, big.perDayInr), ...own], 'sandbox')).moneyInr === 5200 && worstDay(settingsOf(own, 'sandbox')).moneyInr === 0 && worstDay(settingsOf([sharedAt(NOW, 5100), ...own], 'sandbox')).moneyInr === 5100);
const before = settingsOf(own, 'sandbox');
ok('the line shown before saving says when the shared limit is what holds the day', /stays at ₹0\. No limit shared by all agents is set/.test(changeLine(before, before)) && /from ₹0 to ₹5,100\. The limit all agents share holds it there/.test(changeLine(before, { ...before, sharedInr: 5100 })) && /to ₹5,200\.$/.test(changeLine(before, { ...before, sharedInr: 9e9 })));

// ---------- the three real gates on one log, whose writes come back late ----------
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
const inv = (id: string, amount: number, at: number) => ({ ...ev('INVOICE_RECEIVED', { invoice: { id, partyId: 'TCI', number: `N-${id}`, date: at, ccy: 'INR', total: amount, lines: [{ n: 1, code: 'TAX', description: 'GST', ref: '', amount }] } }, at, 'u1'), shipmentId: 'S1' }) as KernelEvent;
const cases = Array.from({ length: 9 }, (_, i) => SITUATIONS['booking-load']({ learner: 'u1', lessonId: 'x', attempt: i + 1, now: NOW - H }));
const PAST = NOW - 40 * 24 * H;
const past = Array.from({ length: 14 }, (_, n) => {
  const id = `OLD${n}`;
  const e = (type: string, k: number, body: object) => ({ ...ev(type, body, PAST + n * H + k, 'u1'), aggregateId: id, shipmentId: id }) as KernelEvent;
  const limits = { perBookingInr: 0, perDayInr: 0 };
  return [
    e('LOAD_PLANNED', 0, { load: { ...cases[0].events.flatMap((x) => (x.type === 'LOAD_PLANNED' ? [x.load] : []))[0], id, ref: id, orderIds: [] } }),
    e('AGENT_BOOKING_PROPOSED', 1, { proposal: { id: `P${id}`, agent: 'carrier', loadId: id, loadRef: id, legs: [{ legSeq: 1, mode: 'road', from: 'X', to: 'Y', leftOut: [], options: [{ partyId: 'P', rank: 1, price: { kind: 'contract', rateInr: 10 } }] }], totalInr: 10, waits: [], limits } }),
    e('AGENT_BOOKING_DECIDED', 2, { proposalId: `P${id}`, decision: 'approved', limits }),
    e('AGENT_BOOKING_MADE', 3, { proposalId: `P${id}`, loadId: id, alone: false, costInr: 10, legs: [{ legSeq: 1, partyId: 'P', rateInr: 10, tenderId: `T${id}` }], limits }),
    e('LOAD_BOOKED', 4, { loadId: id, bookedShipmentId: `S${id}` }),
  ];
}).flat();
const ships = new Map(Array.from({ length: 14 }, (_, i) => { const at = PAST + i * H + 5 * 24 * H; return [`SOLD${i}`, { id: `SOLD${i}`, plan: { ref: '', clientId: 'KES' }, lastEventAt: at, actualDelivery: at, modes: ['road'], events: [], legs: [{ seq: 1, mode: 'road', partyId: 'P', from: 'X', to: 'Y', details: {}, milestones: [{ code: 'DELIVERED', plannedAt: at, act: at, locationId: 'Y' }] }] } as unknown as ShipmentState]; }));
const auto = new Set(cases.filter((_, i) => i % 2).map((c) => String(c.facts.loadId)));
const loads = cases.flatMap((c) => c.events).map((e) => (e.type === 'LOAD_PLANNED' && auto.has(e.load.id) ? ({ ...e, load: { ...e.load, autopilot: true } } as KernelEvent) : e));
const sorted = (l: KernelEvent[]) => [...l].sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1));
const gctx = (events: KernelEvent[], now: number): GateCtx => ({ facts: makeFacts({ events, shipments: new Map(), exceptions: [], staging: [], incidents: [], workspace: 'sandbox' }), role: 'admin', me: 'admin', now, runner: 'page' });
const better: Rehearsal = { verdict: 'better', why: 'In the twin it arrives in time.', key: 'k', at: NOW, runs: 4000 };
const bctx = (events: KernelEvent[], at: number): BookingCtx => {
  const ord = projectOrders(events, ships, at);
  const a = projectAudit(events, new Map(), ord.loads, undefined, true);
  return { events, loads: ord.loads, shipments: ships, cards: scorecards([], ord.tenders), rateCards: a.cards, evidence: a.evidence, blocked: new Set<string>(), workspace: 'sandbox', role: 'contributor', me: 'u1', now: at, rehearsed: () => ({ ...better, at }) };
};
// the freight audit earns acting alone, once for every run
let earned: KernelEvent[] = sorted([...sampleSeed({ workspace: 'sandbox', now: NOW - H, cards: new Map(), dieselWeeks: new Set(), has: () => false }), ...loads, ...past]);
{
  let t = NOW - 30 * 24 * H;
  const go = (evs: KernelEvent[]) => { if (evs.length) guardAgents(evs, mods, gctx(earned, t)), earned.push(...evs); };
  go([modeEvent(D, 'propose', gctx(earned, t))]);
  for (let i = 0; i < 16; i++) {
    t += 26 * H;
    earned.push(inv(`E${i}`, 100, t));
    go(recordRun(mods, gctx(earned, t)));
    t += H;
    go(decideEvents([...bookOf(gctx(earned, t).facts).proposals.values()].find((p) => p.status === 'waiting')!.id, 'approved', undefined, mods, gctx(earned, t)));
  }
  t += 2 * H;
  go([modeEvent(D, 'alone', gctx(earned, t))]);
  go([limitsEvent(D, { perDay: 20, perActionInr: 60_000, perDayInr: 150_000 }, gctx(earned, t))]);
  earned = sorted([...earned, { ...ev('AGENT_BOOKING_LIMITS_SET', { perBookingInr: 90_000, perDayInr: 250_000 }, NOW - H), shipmentId: '_booking' }, ev('OPS_LIMITS_SET', { level: 2, perActionInr: 9000, perIncidentInr: 25_000, perDayInr: 80_000 }, NOW - H)]);
}
const shipAt = (i: number) => ({ id: `s${i}`, mitigations: [], plan: { ref: `R${i}`, clientId: 'KES', refs: {}, weightKg: 1000 }, legs: [{ seq: 1, mode: 'ocean', from: 'SHA', to: ['NSA', 'SIN', 'RTM'][i % 3], partyId: 'MAEU', details: {}, milestones: [{ code: 'CUSTOMS_CLEARED' }] }] }) as unknown as ShipmentState;
const fleet = new Map(Array.from({ length: 80 }, (_, i) => shipAt(i)).map((s) => [s.id, s]));
interface Run {
  did: { at: number; inr: number; who: string }[];
  stopped: number;
}
/** One run of the three gates. A write is in `held` until it comes back, up to three hours later. `sees` is what the shared check
 *  is given: everything written, or, to show that the check matters, only what has come back. */
const run = (shared: number, sees: 'all' | 'back', seed: number): Run => {
  const q = rng(seed);
  const n = (k: number) => Math.floor(q() * k);
  const back: KernelEvent[] = [...earned, sharedAt(NOW - H, shared)];
  let held: { at: number; events: KernelEvent[] }[] = [];
  const out: Run = { did: [], stopped: 0 };
  let at = NOW,
    ship = 0,
    bill = 0,
    load = 0;
  // what the gates see in the control run: each one its own late writes and nobody else's, as before #1459
  const mine = (who: string) => sorted([...back, ...held.filter((h) => sees === 'all' || (h as { who?: string }).who === who).flatMap((h) => h.events)]);
  const put = (who: string, inr: number, doc: KernelEvent[], gate: () => void) => {
    const why = said(() => {
      gate();
      guardShared(doc, () => mine(who), at, 'sandbox');
    });
    if (why) {
      if (!/24 hours|shared|a booking\.|alone may still spend/.test(why)) throw new Error(why);
      out.stopped++;
      return;
    }
    held.push({ at: at + Math.round(q() * 3 * H), events: doc, who } as { at: number; events: KernelEvent[] });
    if (inr) out.did.push({ at, inr, who });
  };
  while (at < NOW + 40 * H) {
    at += Math.round(q() * 2 * H);
    back.push(...held.filter((h) => h.at <= at).flatMap((h) => h.events));
    held = held.filter((h) => h.at > at);
    const turn = n(4);
    if (turn === 0) {
      back.push(inv(`X${seed}_${bill++}`, 5000 + n(55) * 1000, at));
      const evs = recordRun(mods, gctx(mine('audit'), at));
      if (evs.length) put('audit', 0, evs, () => guardAgents(evs, mods, gctx(mine('audit'), at)));
      at += 2000;
      const c = gctx(mine('audit'), at);
      const next = aloneNow(mods, c)[0];
      if (next) {
        const doc = doneEvents(next.id, true, mods, c);
        put('audit', next.moneyInr!, doc, () => guardAgents(doc, mods, c));
      } else if ([...bookOf(c.facts).proposals.values()].some((p) => p.status === 'waiting' && aloneErrors(p, c).some((x) => /they may spend together/.test(x)))) out.stopped++;
    } else if (turn === 1) {
      const events = mine('room');
      const actions = Array.from({ length: 2 }, () => ({ ...candidatesFor(fleet.get(`s${ship++ % 80}`)!)[0], avoidedInr: 1e6 }));
      const saved = ev('OPS_PLAN', { plan: { id: `P${seed}_${ship}`, ref: 'OPS', incidentId: 'i', incidentTitle: 'x', createdAt: at, budgetInr: 60_000, actions, exceptions: [], resources: [] } }, at, 'ann');
      const plan = projectPlans([saved])[0];
      const alone = { limits: projectLimits(events), earned: new Set<LeverKind>(actions.map((a) => a.kind)), spentInr: spentAlone(events, at), sharedLeftInr: sharedLeft(events, at) };
      const ids = withinLimits(plan, alone.limits, alone.earned, alone.spentInr, alone.sharedLeftInr);
      if (ids.length < 2) out.stopped++;
      put('room', 0, [saved], () => {});
      if (ids.length) for (const e of decisionEvents(plan, ids, fleet, [], 'ann', true, at, alone).events) put('room', e.type === 'MITIGATION' ? e.costInr : 0, [e], () => guardRoom([e], () => mine('room'), at));
    } else if (load < cases.length) {
      const id = String(cases[load++].facts.loadId);
      const x = bctx(mine('desk'), at);
      const l = x.loads.get(id)!;
      if (auto.has(id)) {
        const rateInr = 15_000 + n(40) * 1000;
        const t = { ...tenderEvent(l, 1, { partyId: 'TCI', rank: 1, rate: rateInr, ccy: 'INR', rateInr } as Parameters<typeof tenderEvent>[2], 'system', 'system'), occurredAt: at, recordedAt: at } as Extract<KernelEvent, { type: 'TENDER_SENT' }>;
        const doc = [{ ...t, tender: { ...t.tender, sentAt: at, expiresAt: at + 90 * H } } as KernelEvent];
        if (autopilotWaits(l, t.tender, x).length) out.stopped++;
        else put('desk', rateInr, doc, () => guardAutopilot(doc, () => x));
      } else {
        const e = proposeBooking(draftBooking(l, x)!, x);
        const doc: KernelEvent[] = [e];
        const no = said(() => doc.push(...bookingEvents(e.proposal.id, { alone: true }, { ...x, events: [...x.events, e] })));
        if (no) out.stopped++;
        put('desk', no ? 0 : e.proposal.totalInr, doc, () => guardBooking(doc, x));
      }
    }
  }
  return out;
};
const most = (d: Run['did']) => d.reduce((m, x) => Math.max(m, d.filter((y) => y.at >= x.at && y.at < x.at + 24 * H).reduce((a, y) => a + y.inr, 0)), 0);
let above = '',
  steps = 0,
  waited = 0,
  over = 0,
  near = 0;
const agents = new Set<string>();
const RUNS = 24;
for (let i = 0; i < RUNS; i++) {
  const shared = 60_000 + pick(12) * 10_000;
  const a = run(shared, 'all', 100 + i);
  steps += a.did.length;
  waited += a.stopped;
  a.did.forEach((d) => agents.add(d.who));
  if (most(a.did) > shared) above = `${most(a.did)} over ${shared}`;
  if (most(a.did) > shared * 0.9) near++;
  if (most(run(shared, 'back', 100 + i).did) > shared) over++;
}
ok(`with late writes, no 24 hours of any run goes over the shared limit (${RUNS} runs, ${steps} steps alone, ${waited} left to a person)`, !above && steps > RUNS * 2 && waited > RUNS && agents.size === 3, above || `${steps} ${waited} ${[...agents]}`);
ok('and most come close to it, so the runs do press on it', near > RUNS / 2, `${near} of ${RUNS}`);
ok('while gates that each see only their own late writes do go over it, so the shared list is what holds it', over > 0, `${over} of ${RUNS}`);
done();
