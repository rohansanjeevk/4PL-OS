// Receipts for Carrier desk bookings and ops room moves (#1451), made from what the real gates wrote: each shows the limits in force
// and which one allowed the step, the ops room's ceiling for a day included; the separate checker, which uses none of the app's
// code, names the line of every forgery tried; and a client's copy holds no amount, no name, no carrier and nobody else's shipment.
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ok, done } from './_ok';
import { sharedAt } from './_shared';
import { makeSeal } from '../../src/kernel/chain';
import { makePlan, creationEvent, script } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { CLIENT, PARTY } from '../../src/kernel/ref';
import { SITUATIONS } from '../../src/kernel/academy';
import '../../src/kernel/lessons';
import { sampleSeed } from '../../src/kernel/samplecards';
import { bookingEvents, cancelBookingEvents, draftBooking, guardBooking, projectBookings, proposeBooking, refuseBooking, type BookingCtx } from '../../src/kernel/bookingagent';
import { projectOrders, scorecards } from '../../src/kernel/orders';
import { projectAudit } from '../../src/kernel/audit';
import { decisionEvents, guardRoom, projectLimits, projectPlans, rejectionEvent, spentAlone, withinLimits, type Limits } from '../../src/kernel/ops';
import { earnedKinds, projectBars, standings } from '../../src/kernel/autonomy';
import { acceptance, decidedMoves } from '../../src/kernel/overrides';
import { projectReviews } from '../../src/kernel/review';
import { candidatesFor } from '../../src/kernel/mitigate';
import { sharedLeft } from '../../src/kernel/sharedlimit';
import type { Rehearsal } from '../../src/kernel/agents/rehearse';
import { lineHash, lineWords, LINE_LABEL, linkOf, type LineKind, type Receipt } from '../../src/kernel/receipt';
import { bookingReceipt, moveReceipt, type SpendInput, type SpendReceipt } from '../../src/kernel/receiptspend';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const H = 36e5;
const sorted = (l: KernelEvent[]) => [...l].sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1));
const said = async (f: () => unknown) => { try { await f(); return ''; } catch (e) { return (e as Error).message; } };
const nameOf = (id: string) => ({ boss: 'Asha Rao', ann: 'Ann Pinto' })[id] ?? id;

// ---------- bookings, through the Carrier desk's own gate ----------
const NOW = Date.UTC(2026, 11, 21, 6);
const cases = [1, 2, 3, 4].map((n) => SITUATIONS['booking-load']({ learner: 'u1', lessonId: 'x', attempt: n, now: NOW - H }));
const loadId = (i: number) => String(cases[i].facts.loadId);
const seed = sampleSeed({ workspace: 'sandbox', now: NOW - H, cards: new Map(), dieselWeeks: new Set(), has: () => false });
const tried: Rehearsal = { verdict: 'better', why: 'In the twin it arrives in time.', key: 'k', at: NOW, runs: 4000 };
const PAST = NOW - 40 * 24 * H;
const N = 14;
/** What earns booking alone: people approved the first choice, and the shipments ran on time. */
const record = Array.from({ length: N }, (_, n) => {
  const id = `OLD${n}`;
  const at = PAST + n * H;
  const e = (type: string, k: number, body: object) => ({ id: `${id}${type}`, aggregateId: id, shipmentId: id, type, occurredAt: at + k, recordedAt: at + k, source: 'manual', actor: 'u1', ...body }) as unknown as KernelEvent;
  const legs = [{ legSeq: 1, mode: 'road', from: 'X', to: 'Y', leftOut: [], options: [{ partyId: 'P', rank: 1, price: { kind: 'contract', rateInr: 10 } }] }];
  const zero = { perBookingInr: 0, perDayInr: 0 };
  return [
    e('LOAD_PLANNED', 0, { load: { ...cases[0].events.flatMap((x) => (x.type === 'LOAD_PLANNED' ? [x.load] : []))[0], id, ref: id, orderIds: [] } }),
    e('AGENT_BOOKING_PROPOSED', 1, { proposal: { id: `P${id}`, agent: 'carrier', loadId: id, loadRef: id, legs, totalInr: 10, waits: [], limits: zero } }),
    e('AGENT_BOOKING_DECIDED', 2, { proposalId: `P${id}`, decision: 'approved', limits: zero }),
    e('AGENT_BOOKING_MADE', 3, { proposalId: `P${id}`, loadId: id, alone: false, costInr: 10, legs: [{ legSeq: 1, partyId: 'P', rateInr: 10, tenderId: `T${id}` }], limits: zero }),
    e('LOAD_BOOKED', 4, { loadId: id, bookedShipmentId: `SOLD${n}` }),
  ];
}).flat();
// real shipments that ran to plan, so that what each looked like at any moment can be worked out from its own history
const oldShips = new Map(
  Array.from({ length: N }, (_, n) => {
    const m = makePlan(n, 7, PAST, 1);
    const plan = { ...m.plan, ref: `OLD-${n}`, clientId: 'KES' };
    const id = `SOLD${n}`;
    const events = [creationEvent(id, plan, PAST + n * H), ...plan.legs.flatMap((l) => l.milestones.map((x) => ({ id: `${id}${l.seq}${x.code}`, aggregateId: id, shipmentId: id, type: 'MILESTONE', legSeq: l.seq, code: x.code, classifier: 'ACT', at: x.plannedAt, locationId: x.locationId, occurredAt: PAST + n * H + 1000 + l.seq, recordedAt: PAST + n * H + 1000 + l.seq, source: 'sim', actor: 'sim' }) as unknown as KernelEvent))];
    return [id, project(events, NOW).get(id)!] as const;
  }),
);
let log: KernelEvent[] = sorted([...seed, ...cases.flatMap((c) => c.events), ...record, sharedAt(NOW, 200_000)]);
const ctx = (now: number, o: Partial<BookingCtx> = {}): BookingCtx => {
  const events = sorted(log);
  const ord = projectOrders(events, oldShips, now);
  const audit = projectAudit(events, new Map(), ord.loads, undefined, true);
  return { events, loads: ord.loads, shipments: oldShips, cards: scorecards([], ord.tenders), rateCards: audit.cards, evidence: audit.evidence, blocked: new Set<string>(), workspace: 'sandbox', role: 'contributor', me: 'ann', now, rehearsed: () => ({ ...tried, at: now }), ...o };
};
const write = (evs: KernelEvent[], c: BookingCtx) => {
  guardBooking(evs, c);
  log.push(...evs);
};
const propose = (i: number, now: number, o?: Partial<BookingCtx>) => {
  const c = ctx(now, o);
  const e = proposeBooking(draftBooking(c.loads.get(loadId(i)), c)!, c);
  write([e], c);
  return e.proposal;
};
const COST = [0, 1, 2, 3].map((i) => draftBooking(ctx(NOW).loads.get(loadId(i)), ctx(NOW))!.totalInr);
const top = Math.max(...COST) + 1000;
const bookLimit = (perBookingInr: number, perDayInr: number, at: number) => write([{ id: `lim${at}`, aggregateId: '_booking', shipmentId: '_booking', type: 'AGENT_BOOKING_LIMITS_SET', perBookingInr, perDayInr, occurredAt: at, recordedAt: at, source: 'manual', actor: 'boss' } as KernelEvent], ctx(at, { role: 'admin', me: 'boss' }));

const byAnn = propose(0, NOW);
const second = byAnn.legs[0].options[1];
write(bookingEvents(byAnn.id, { alone: false, picks: { 1: second.partyId } }, ctx(NOW + 60_000)), ctx(NOW + 60_000));
const T1 = NOW + H;
bookLimit(top, COST[1] + COST[2], T1);
const a1 = propose(1, T1 + 1000);
write(bookingEvents(a1.id, { alone: true }, ctx(T1 + 2000)), ctx(T1 + 2000));
const a2 = propose(2, T1 + H);
write(bookingEvents(a2.id, { alone: true }, ctx(T1 + H + 1000)), ctx(T1 + H + 1000));
const a3 = propose(3, T1 + 2 * H);
const bookIn = (now = T1 + 3 * H, events = log): SpendInput => ({ events: sorted(events), shipments: oldShips, workspace: 'sandbox', nameOf, now });

// ---------- moves, through the ops room's own gate ----------
const T0 = Date.UTC(2026, 11, 1);
const all = Array.from({ length: 1200 }, (_, i) => makePlan(i, 99, T0, 12)).map((m, i) => ({ ...m, plan: { ...m.plan, ref: `4PL-2611-${String(i + 1).padStart(4, '0')}` } }));
const fleet = all.map((m) => ({ ...m, events: [creationEvent(m.id, m.plan, m.createdAt), ...script(m.id, m.plan, [])].filter((e) => e.recordedAt <= T0) })).filter((m) => m.events.length > 4 && candidatesFor(project(m.events, T0).get(m.id)!).some((c) => c.kind === 'PRIORITY_CUSTOMS'));
const ev = (type: string, body: object, at: number, actor = 'boss', id = '') => ({ id: id || `${type}${at}`, aggregateId: '_ops', shipmentId: '_ops', type, occurredAt: at, recordedAt: at, source: 'manual', actor, ...body }) as unknown as KernelEvent;
const LIM: Limits = { level: 2, perActionInr: 6000, perIncidentInr: 10_000, perDayInr: 14_000 };
const room: KernelEvent[] = [];
const history = new Map(fleet.map((m) => [m.id, [...m.events]]));
for (const m of fleet) history.get(m.id)!.push({ id: `seal-${m.id}`, aggregateId: `chain:${m.id}`, shipmentId: m.id, type: 'CHAIN_SEALED', seal: (await makeSeal(m.id, m.events, null, T0 + 1))!, occurredAt: T0 + 1, recordedAt: T0 + 1, source: 'system', actor: 'boss' } as KernelEvent);
const shipsAt = (t: number) => new Map([...history].map(([id, evs]) => [id, project(sorted(evs), t).get(id)!] as const));
const roomLog = () => sorted([...room, ...[...history.values()].flat()]);
// fourteen earlier plans of one move each: people approved them, and the shipments were on time
for (let i = 0; i < 14; i++) {
  const at = T0 - (20 - i) * 24 * H;
  room.push(ev('OPS_PLAN', { plan: { id: `OLD${i}`, ref: `OPS-OLD${i}`, incidentId: 'x', incidentTitle: 'x', createdAt: at, budgetInr: 60_000, actions: [{ id: `old${i}`, sid: `old${i}`, kind: 'PRIORITY_CUSTOMS', legSeq: 1, costInr: 5000, avoidedInr: 9000 }], exceptions: [], perShip: [] } }, at, 'ann', `pl${i}`));
  room.push(ev('OPS_PLAN_DECIDED', { planId: `OLD${i}`, approved: [`old${i}`], auto: false }, at + H, 'ann', `de${i}`));
  room.push(ev('OPS_REVIEWED', { planId: `OLD${i}`, review: { ref: `OPS-OLD${i}`, moves: [{ id: `old${i}`, sid: `old${i}`, ref: 'x', lever: 'Priority customs clearance', verdict: 'on time' }] } }, at + 5 * 24 * H, 'system', `re${i}`));
}
room.push(ev('OPS_LIMITS_SET', LIM, T0 + 1000), sharedAt(T0 + 1000, 20_000));
// the freight audit has approved an invoice alone that day, which counts towards the limit all agents share (#1459)
room.push(ev('AGENT_PROPOSED', { duty: 'finance.audit', shadow: false, proposals: [{ id: 'AP1', duty: 'finance.audit', action: 'approve', target: { kind: 'invoice', id: 'I1', ref: 'N-1' }, evidence: [], moneyInr: 3000, contacts: 'none' }], withdrawn: [] }, T0 + 1500, 'desk:finance.audit'));
room.push(ev('AGENT_DONE', { proposalId: 'AP1', duty: 'finance.audit', action: 'approve', alone: true, moneyInr: 3000, effects: [], limits: { perDay: 1, perActionInr: 3000, perDayInr: 3000 } }, T0 + 1600, 'desk:finance.audit'));
if (fleet.length < 8) throw new Error(`only ${fleet.length} shipments wait at customs`);
let next = 0;
const planOf = (n: number, at: number, more: object = {}) => {
  const ships = shipsAt(at);
  const actions = fleet.slice(next, (next += n)).map((m) => ({ ...candidatesFor(ships.get(m.id)!).find((c) => c.kind === 'PRIORITY_CUSTOMS')!, pBase: 0.6, pPlan: 0.2, savedH: 9, avoidedInr: 40_000, by: 'customs' as const, reason: 'The broker can file today.', ...more }));
  room.push(ev('OPS_PLAN', { plan: { id: `P${at}`, ref: `OPS-${at % 1e6}`, incidentId: 'inc', incidentTitle: 'Customs slowdown at Mundra', createdAt: at, mode: 'rules', budgetInr: 60_000, actions, exceptions: [], perShip: [], resources: [{ id: actions[0].uses[0].resource, label: 'x', cap: 99, used: 0, source: 'set' }] } }, at, 'ann'));
  return projectPlans(room).find((p) => p.id === `P${at}`)!;
};
const orderAlone = (plan: ReturnType<typeof planOf>, at: number) => {
  const before = roomLog();
  const earned = earnedKinds(standings(acceptance(decidedMoves(projectPlans(before), before)), projectReviews(before).values(), projectBars(before)));
  const alone = { limits: projectLimits(before), earned, spentInr: spentAlone(before, at), sharedLeftInr: sharedLeft(before, at) };
  const ids = withinLimits(plan, alone.limits, alone.earned, alone.spentInr, alone.sharedLeftInr);
  const d = decisionEvents(plan, ids, shipsAt(at), [], 'ann', true, at, alone);
  for (const e of d.events) {
    guardRoom([e], roomLog, at);
    (e.type === 'MITIGATION' ? history.get(e.shipmentId)! : room).push(e);
  }
  return ids;
};
const orderByPerson = (plan: ReturnType<typeof planOf>, ids: string[], at: number) => {
  for (const e of decisionEvents(plan, ids, shipsAt(at), [], 'ann', false, at).events) (e.type === 'MITIGATION' ? history.get(e.shipmentId)! : room).push(e);
};
const p1 = planOf(3, T0 + 2 * H);
const ids1 = orderAlone(p1, T0 + 2 * H + 5000);
const p2 = planOf(2, T0 + 5 * H);
const ids2 = orderAlone(p2, T0 + 5 * H + 5000);
const p3 = planOf(2, T0 + 6 * H);
orderByPerson(p3, [p3.actions[0].id], T0 + 7 * H);
room.push(ev('MOVE_DECLINED', { planId: p3.id, moveId: p3.actions[1].id, reason: 'The client asked us not to' }, T0 + 7 * H + 5, 'ann'));
const p4 = planOf(1, T0 + 8 * H);
const TN = T0 + 9 * H;
const moveIn = (now = TN): SpendInput => ({ events: roomLog(), shipments: shipsAt(now), workspace: 'sandbox', nameOf, now });

// ---------- the checker, alone in an empty folder ----------
const dir = mkdtempSync(join(tmpdir(), 'spend-'));
copyFileSync('tools/verify-receipt.mjs', join(dir, 'verify-receipt.mjs'));
const check = (r: unknown, digest?: string) => {
  writeFileSync(join(dir, 'r.json'), JSON.stringify(r));
  const p = spawnSync(process.execPath, ['verify-receipt.mjs', 'r.json', ...(digest ? [digest] : [])], { cwd: dir, encoding: 'utf8' });
  return { code: p.status, out: p.stdout + p.stderr, broken: p.stdout.split('\n').filter((l) => l.startsWith('BROKEN')) };
};
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v));
/** One line changed by somebody who knows the format, with every hash and link worked out again. */
const rebuild = async (x: Receipt) => {
  const { createHash } = await import('node:crypto');
  let link = createHash('sha256').update('4pl-os/receipt/1').digest('hex');
  for (const l of x.lines) {
    if (l.data) l.hash = await lineHash(l.salt!, l.data);
    l.link = link = await linkOf(link, l.kind, l.hash);
  }
  x.digest = link;
  return x;
};
const recordOf = (type: string) => (l: Receipt['lines'][number]) => l.kind === 'event' && (l.data?.event as { type?: string } | undefined)?.type === type;
type Where = LineKind | ((l: Receipt['lines'][number]) => boolean);
const forge = async (r: Receipt, where: Where, edit: (d: any) => void) => {
  const x = copy(r);
  const l = x.lines.find((y) => (typeof where === 'string' ? y.kind === where : where(y)))!;
  edit(l.data);
  const plain = check(x).broken;
  const res = check(await rebuild(x));
  return { n: l.n, plain, ...res };
};
/** Changed as it stands, it fails on that line; worked out again, it still fails, and a line it names is `on`. */
const caught = async (name: string, r: Receipt, where: Where, edit: (d: any) => void, why: RegExp) => {
  const f = await forge(r, where, edit);
  ok(name, f.plain.some((b) => b.startsWith(`BROKEN  Line ${f.n} (`) && /changed after/.test(b)) && f.code === 1 && f.broken.some((b) => /^BROKEN {2}Line \d+ \(/.test(b) && why.test(b)), f.broken.join('\n') || f.out);
};
const line = (r: Receipt, kind: LineKind) => r.lines.find((l) => l.kind === kind)?.data as Record<string, any>;
const words = (r: Receipt, kind: LineKind) => lineWords(r.lines.find((l) => l.kind === kind)!);
const copyOf = (s: SpendReceipt) => ('copy' in s.client ? s.client.copy : null)!;
const readable = (r: Receipt) => r.lines.every((l) => LINE_LABEL[l.kind] && lineWords(l).length > 3 && !/undefined|NaN|\[object|null/.test(lineWords(l)));

try {
  // ---------- a booking made alone ----------
  const b1 = await bookingReceipt(a2.id, bookIn());
  const c1 = check(b1.receipt, b1.receipt.digest);
  ok('a booking made alone has a receipt the separate checker passes', c1.code === 0 && /PASSED.*the one you were sent/.test(c1.out), c1.out);
  ok('it shows each limit and what the booking came to against it, the day’s included', line(b1.receipt, 'allowed').by === 'limits' && JSON.stringify(line(b1.receipt, 'allowed').tests) === JSON.stringify([{ limit: 'perBookingInr', inr: COST[2], most: top, ok: true }, { limit: 'perDayInr', inr: COST[1] + COST[2], most: COST[1] + COST[2], ok: true }, { limit: 'sharedInr', inr: COST[1] + COST[2], most: 200_000, ok: true }]) && /Allowed by the limits/.test(c1.out) && /in 24 hours: inside/.test(c1.out), JSON.stringify(line(b1.receipt, 'allowed')));
  ok('the day before it is the gate’s own figure, item by item', line(b1.receipt, 'spent').inr === COST[1] && line(b1.receipt, 'spent').items[0].id === a1.id);
  ok('it had earned it, from the record as it stood then', line(b1.receipt, 'earned').earned === true, line(b1.receipt, 'earned').why);
  ok('and every line reads as words', readable(b1.receipt), b1.receipt.lines.map(lineWords).join('\n'));
  // ---------- one a person approved, with another carrier, and one that waits ----------
  const b2 = await bookingReceipt(byAnn.id, bookIn());
  const c2 = check(b2.receipt);
  ok('one a person approved passes, says acting alone was off, and shows the carrier picked', c2.code === 0 && line(b2.receipt, 'allowed').by === 'a person' && /Acting alone was off/.test(words(b2.receipt, 'allowed')) && line(b2.receipt, 'options').legs[0].chosen === second.partyId && line(b2.receipt, 'money').doneInr === second.price.rateInr && /Decided by a person/.test(c2.out) && readable(b2.receipt), c2.out);
  const b3 = await bookingReceipt(a3.id, bookIn());
  const c3 = check(b3.receipt);
  ok('one that waits says which limit it would pass', c3.code === 0 && line(b3.receipt, 'allowed').by === 'nobody' && line(b3.receipt, 'allowed').tests.map((t: any) => t.ok).join() === 'true,false,true' && /in 24 hours: over/.test(c3.out) && /would pass the limit/.test(words(b3.receipt, 'allowed')) && readable(b3.receipt), c3.out);
  const kept = log;
  log = [...kept];
  write(refuseBooking(a3.id, 'Not this carrier', ctx(T1 + 3 * H)), ctx(T1 + 3 * H));
  const b4 = await bookingReceipt(a3.id, bookIn(T1 + 4 * H));
  ok('one a person refused passes, with the reason kept among the names', check(b4.receipt).code === 0 && line(b4.receipt, 'decision').decision === 'refused' && /Not this carrier/.test(words(b4.receipt, 'people')), check(b4.receipt).out);
  write(cancelBookingEvents(a2.id, 'The client moved the date', ctx(T1 + 3 * H)), ctx(T1 + 3 * H));
  const b5 = await bookingReceipt(a2.id, bookIn(T1 + 4 * H));
  ok('one cancelled later still passes, and says so', check(b5.receipt).code === 0 && /cancelled it afterwards/.test(words(b5.receipt, 'outcome')), check(b5.receipt).out);
  log = [...kept];
  bookLimit(0, 0, T1 + 3 * H);
  ok('a limit changed afterwards does not change what the receipt says was in force', line((await bookingReceipt(a2.id, bookIn(T1 + 4 * H))).receipt, 'limits').inForce.perBookingInr === top);
  log = kept;
  const old = log.map((e) => (e.type === 'AGENT_BOOKING_PROPOSED' && e.proposal.id === a2.id ? { ...e, proposal: { ...e.proposal, rehearsal: undefined } } : e)) as KernelEvent[];
  const b6 = check((await bookingReceipt(a2.id, bookIn(undefined, old))).receipt);
  ok('where the twin’s last result was not kept, the checker says it cannot check that', b6.code === 0 && /^NOTE .*twin result/m.test(b6.out), b6.out);

  // ---------- forged bookings ----------
  const B = b1.receipt;
  await caught('a booking’s limit raised in one place is named', B, 'limits', (d) => (d.inForce.perBookingInr = 9e6), /limits in force|which limit/);
  await caught('raised everywhere on that line, it does not match the record of the booking', B, 'limits', (d) => (d.inForce.perDayInr = d.applied.perDayInr = 9e6), /other limits than the receipt gives|as the limit in 24 hours/);
  await caught('a booking moved under another limit is named', B, 'allowed', (d) => (d.tests[1].limit = 'perBookingInr'), /every limit/);
  await caught('a limit left out of the line for them is named', B, 'allowed', (d) => d.tests.pop(), /every limit/);
  await caught('what it came to, lowered', B, 'allowed', (d) => (d.tests[1].inr = 1), /the other lines come to/);
  await caught('an amount changed on the line for the money', B, 'money', (d) => (d.doneInr = d.proposedInr = 1), /the money says|other lines come to/);
  await caught('an earlier booking dropped from the day', B, 'spent', (d) => ((d.items = []), (d.actions = 0), (d.inr = 0)), /the other lines come to/);
  await caught('a cheaper price on the shortlist', B, 'options', (d) => (d.legs[0].options[0].rateInr = 5), /other carriers or prices/);
  await caught('a price that was only an estimate, hidden or not', B, 'options', (d) => (d.legs[0].options[0].estimate = 'x'), /a person had to decide/);
  await caught('another carrier on the tender', B, recordOf('TENDER_SENT'), (d) => (d.event.tender.partyId = 'MAEU'), /asks another carrier/);
  await caught('the limits changed on the record of the booking', B, recordOf('AGENT_BOOKING_MADE'), (d) => (d.event.limits.perBookingInr = 9e6), /other limits/);
  await caught('a person’s decision written over one nobody took', B, 'decision', (d) => ((d.by = 'a person'), (d.decision = 'approved'), (d.at = 1)), /done alone|who decided/);
  await caught('acting alone passed off as earned when it was not', B, 'earned', (d) => (d.earned = false), /had not earned/);
  await caught('one a person approved, passed off as allowed by the limits', b2.receipt, 'allowed', (d) => ((d.by = 'limits'), (d.on = true), d.tests.forEach((t: any) => (t.ok = true))), /who decided|whether acting alone was on/);
  await caught('one that waits, passed off as inside the day’s limit', b3.receipt, 'allowed', (d) => (d.tests[1].ok = true), /whether the step was inside/);
  await caught('a booking’s receipt passed off as one for everyday work, with its weaker checks', B, 'about', (d) => delete d.what, /version of the file/);
  const v1 = copy(B);
  v1.version = 1;
  ok('nor by its version alone, which is not in the digest', check(v1).broken.some((b) => /version of the file/.test(b)), check(v1).out);

  // ---------- a booking's client copy ----------
  const cb = copyOf(b1);
  const cbc = check(cb, B.digest);
  const text = JSON.stringify(cb);
  const carriers = a2.legs.flatMap((g) => g.options.map((o) => PARTY[o.partyId].name));
  ok('a booking’s client copy passes with the same digest', cbc.code === 0 && cb.digest === B.digest && cb.copy === 'client', cbc.out);
  ok('it holds no amount, no limit, no carrier and nobody’s name', !/₹|Inr"|Asha|Ann Pinto|rateInr/.test(text) && carriers.length > 1 && carriers.every((c) => !text.includes(c)), text.match(/₹[^"]*|"[^"]*Inr"/)?.[0]);
  ok('nor another client', Object.values(CLIENT).every((c) => c.id === cases[2].events.flatMap((e) => (e.type === 'LOAD_PLANNED' ? [e.load.clientId] : []))[0] || !text.includes(c.name)));
  ok('it still says what was done, that it was inside limits, and that amounts were left out', (['about', 'rule', 'reason', 'mode', 'decision', 'done'] as LineKind[]).every((k) => cb.lines.some((l) => l.kind === k && l.data)) && /left out of this copy/.test(cbc.out) && /what carriers charge/.test(lineWords(cb.lines.find((l) => l.kind === 'options')!)), cb.lines.filter((l) => !l.data).map((l) => `${l.kind}: ${l.leftOut}`).join('\n'));
  const mixed = log.map((e) => (e.type === 'LOAD_PLANNED' && e.load.id === loadId(2) ? { ...e, load: { ...e.load, clientId: 'nobody' } } : e)) as KernelEvent[];
  ok('a load with more than one client’s orders has no client’s copy', 'no' in (await bookingReceipt(a2.id, bookIn(undefined, mixed))).client);

  // ---------- moves ordered alone ----------
  ok('the room ordered two moves alone in one plan, and none in the next, which would have passed its ceiling', ids1.length === 2 && ids2.length === 0, `${ids1.length} ${ids2.length} ${p1.actions.map((a) => a.costInr)}`);
  const m1 = await moveReceipt(p1.id, ids1[0], moveIn());
  const k1 = check(m1.receipt, m1.receipt.digest);
  const M = m1.receipt;
  const together = p1.actions.filter((a) => ids1.includes(a.id)).reduce((n, a) => n + a.costInr, 0);
  ok('a move ordered alone has a receipt the separate checker passes', k1.code === 0 && /PASSED.*the one you were sent/.test(k1.out), k1.out);
  ok('it goes through all three limits, the ceiling for 24 hours last, counting the move ordered with it', JSON.stringify(line(M, 'allowed').tests.map((t: any) => [t.limit, t.inr, t.most, t.ok])) === JSON.stringify([['perActionInr', p1.actions[0].costInr, 6000, true], ['perIncidentInr', together, 10_000, true], ['perDayInr', together, 14_000, true], ['sharedInr', together + 3000, 20_000, true]]) && /against INR 14,000 in 24 hours: inside/.test(k1.out), JSON.stringify(line(M, 'allowed')));
  ok('its facts sit in the shipment’s sealed history, and the order came after the seal', /[1-9]\d* records match a sealed history, 1 came after its last seal/.test(k1.out), k1.out);
  ok('and every line of it reads as words', readable(M), M.lines.map(lineWords).join('\n'));

  // ---------- a person's, one turned down, one waiting ----------
  const m3 = (await moveReceipt(p3.id, p3.actions[0].id, moveIn())).receipt;
  const m3n = (await moveReceipt(p3.id, p3.actions[1].id, moveIn())).receipt;
  const m4 = (await moveReceipt(p4.id, p4.actions[0].id, moveIn())).receipt;
  ok('a move a person approved passes, and says a person decided', check(m3).code === 0 && line(m3, 'allowed').by === 'a person' && /Ann Pinto/.test(words(m3, 'people')) && readable(m3), check(m3).out);
  ok('it shows the ceiling it would have passed', line(m3, 'spent').inr === together && line(m3, 'allowed').tests[2].ok === (together + p3.actions[0].costInr <= 14_000));
  ok('one the person turned down passes, with the reason', check(m3n).code === 0 && line(m3n, 'decision').decision === 'refused' && /asked us not to/.test(words(m3n, 'people')) && readable(m3n), check(m3n).out);
  ok('one that waits passes, and says it waits', check(m4).code === 0 && line(m4, 'about').state === 'waiting' && /waits for a person/.test(check(m4).out) && readable(m4), check(m4).out);
  room.push(rejectionEvent(p4, 'ann', TN));
  const m4r = (await moveReceipt(p4.id, p4.actions[0].id, moveIn(TN + 1000))).receipt;
  room.pop();
  ok('so does one in a plan turned down as a whole', check(m4r).code === 0 && line(m4r, 'about').state === 'refused', check(m4r).out);

  // ---------- forged moves ----------
  await caught('the ceiling for a day raised in one place is named', M, 'limits', (d) => (d.inForce.perDayInr = 9e6), /limits in force|as the limit in 24 hours/);
  await caught('raised as applied too, it does not match the room’s own record', M, 'limits', (d) => (d.inForce.perDayInr = d.applied.perDayInr = 9e6), /other limits than the receipt gives/);
  await caught('the ceiling left out of the limits', M, 'limits', (d) => { delete d.inForce.perDayInr; delete d.applied.perDayInr; }, /one of the limits is missing/);
  await caught('the ceiling left out of what allowed it', M, 'allowed', (d) => d.tests.pop(), /every limit/);
  await caught('a move put under the limit for one plan in place of the day’s', M, 'allowed', (d) => (d.tests[2].limit = 'perIncidentInr'), /every limit/);
  await caught('a day already nearly used, hidden', M, 'spent', (d) => ((d.items = [{ id: 'x', at: line(M, 'done').at - H, inr: 9000 }]), (d.actions = 1), (d.inr = 9000)), /over the limit of INR 14,000 in 24 hours/);
  await caught('an item changed in a day a person’s move is measured against', m3, 'spent', (d) => (d.items[0].inr = 1), /do not add up/);
  await caught('or moved out of the 24 hours', m3, 'spent', (d) => (d.items[0].at -= 30 * H), /outside the 24 hours/);
  await caught('the other move ordered with it, dropped', M, 'together', (d) => ((d.moves = d.moves.filter((m: any) => m.moveId === ids1[0])), (d.inr = d.moves[0].inr)), /the other lines come to|ordered alone together/);
  await caught('a cost lowered on the order itself, against the line for the money', M, recordOf('MITIGATION'), (d) => (d.event.costInr = 1), /line for the money says/);
  await caught('an order that names a person when nobody decided', M, recordOf('MITIGATION'), (d) => (d.event.actor = 'ann'), /who the receipt says decided/);
  await caught('the money lowered everywhere on its line', M, 'money', (d) => (d.doneInr = d.proposedInr = 1), /line for the money/);
  await caught('one that cost more than it was expected to avoid', M, 'money', (d) => (d.avoidedInr = 1), /expected to avoid/);
  await caught('the room’s record of its limits changed', M, recordOf('OPS_ACTED_ALONE'), (d) => (d.event.limits.perDayInr = 9e6), /other limits/);
  await caught('acting alone when the room was only to propose', M, 'mode', (d) => (d.mode = 'propose'), /not set to act alone|limits in force/);
  await caught('a Checker’s fault on a move ordered alone', M, 'check', (d) => (d.faults = [{ check: 'money', why: 'x' }]), /a person had to decide/);
  await caught('another move’s receipt headed with this one', M, 'proposal', (d) => (d.move.id = 'other'), /another|not in it|does not approve/);
  await caught('a person’s move passed off as inside the limits', m3, 'allowed', (d) => (d.by = 'limits'), /who decided/);
  await caught('a fact changed in the sealed history', M, (l) => l.kind === 'event' && (l.data?.event as KernelEvent).type === 'MILESTONE', (d) => (d.event.at += 6 * H), /does not match the seal/);
  // ---------- the limit all agents share (#1459) ----------
  ok('the shared limit is shown with what each agent had spent before it', JSON.stringify(line(M, 'shared').parts) === JSON.stringify([{ id: 'finance.audit', name: 'Freight audit', inr: 3000 }]) && line(M, 'shared').comesTo === together + 3000 && /Freight audit ₹3,000/.test(words(M, 'shared')) && /Shared limit set by/.test(words(M, 'people')), words(M, 'shared'));
  await caught('the shared limit raised on its own line', M, 'shared', (d) => (d.perDayInr = 9e6), /as the limit for all agents/);
  await caught('another agent’s spending hidden', M, 'shared', (d) => ((d.parts = []), (d.spentInr = 0), (d.comesTo -= 3000)), /for all agents in 24 hours, and the other lines come to/);
  await caught('or left in the list and out of the total', M, 'shared', (d) => (d.spentInr = 0), /does not add up to its total/);
  await caught('the step counted for less than it cost', M, 'shared', (d) => ((d.stepInr -= 1000), (d.comesTo -= 1000)), /for this step, and the other lines come to/);
  await caught('the room’s own part made up', m3, 'shared', (d) => (d.parts.find((p: any) => p.id === 'lead.room').inr = 1), /does not add up|another amount for this agent/);
  await caught('one over the shared limit passed off as inside it', M, 'shared', (d) => ((d.parts[0].inr = 15_000), (d.spentInr = 15_000), (d.comesTo = together + 15_000)), /so a person had to decide/);
  await caught('a shared limit set after the act', M, 'shared', (d) => (d.setAt = line(M, 'done').at + 1), /not set before the action/);
  await caught('the hours it counts moved', M, 'shared', (d) => (d.from -= H), /other hours than the 24/);
  await caught('the shared limit left out of what allowed it', M, 'allowed', (d) => d.tests.pop(), /every limit/);
  await caught('said not to have been there yet', M, 'shared', (d) => { for (const k of Object.keys(d)) delete d[k]; d.perDayInr = null; }, /every limit/);
  const early = moveIn();
  const mOld = (await moveReceipt(p1.id, ids1[0], { ...early, events: early.events.filter((e) => e.type !== 'AGENT_SHARED_LIMIT_SET') })).receipt;
  ok('one made before there was such a limit says so, and the checker notes it', check(mOld).code === 0 && /There was none yet/.test(words(mOld, 'shared')) && /NOTE {4}This went ahead before there was one limit for all agents/.test(check(mOld).out), check(mOld).out);
  const v2 = copy(mOld);
  v2.lines = v2.lines.filter((l) => l.kind !== 'shared').map((l, i) => ({ ...l, n: i + 1 }));
  ok('a file saved by an earlier version still checks', check(await rebuild(v2)).code === 0, check(v2).out);
  // once the order itself is under a seal, a file rebuilt so that every line agrees on another amount still fails
  const later = moveIn(TN + H);
  const s0 = later.shipments.get(p1.actions.find((a) => a.id === ids1[0])!.sid)!;
  const sealed = { id: 'seal2', aggregateId: `chain:${s0.id}`, shipmentId: s0.id, type: 'CHAIN_SEALED', seal: (await makeSeal(s0.id, s0.events, s0.events.flatMap((e) => (e.type === 'CHAIN_SEALED' ? [e.seal] : []))[0], TN))!, occurredAt: TN, recordedAt: TN, source: 'system', actor: 'boss' } as KernelEvent;
  const Ms = (await moveReceipt(p1.id, ids1[0], { ...later, shipments: new Map([...later.shipments, [s0.id, project(sorted([...s0.events, sealed]), TN + H).get(s0.id)!]]) })).receipt;
  const cheap = copy(Ms);
  for (const l of cheap.lines) {
    const d = l.data as Record<string, any>;
    if (l.kind === 'money') d.doneInr = d.proposedInr = 4000;
    if (l.kind === 'together') (d.moves.find((m: any) => m.moveId === ids1[0]).inr = 4000), (d.inr -= 1000);
    if (l.kind === 'shared') (d.stepInr -= 1000), (d.comesTo -= 1000);
    if (l.kind === 'allowed') (d.tests[0].inr = 4000), (d.tests[1].inr -= 1000), (d.tests[2].inr -= 1000), (d.tests[3].inr -= 1000);
    if (recordOf('MITIGATION')(l)) d.event.costInr = 4000;
  }
  const cheaper = check(await rebuild(cheap));
  ok('an amount changed on every line that gives it still fails against the shipment’s seal', check(Ms).code === 0 && cheaper.broken.length === 1 && /record itself\): it does not match the seal/.test(cheaper.broken[0]), cheaper.broken.join('\n') || cheaper.out);
  const cut = copy(M);
  const at = cut.lines.findIndex((l) => l.kind === 'allowed');
  cut.lines.splice(at, 1);
  ok('the line for the limits taken out is noticed where it was, and as missing when the file is rebuilt', check(cut).broken.some((b) => b.startsWith(`BROKEN  Line ${at + 1} (`)) && check(await rebuild(Object.assign(cut, { lines: cut.lines.map((l, i) => ({ ...l, n: i + 1 })) }))).broken.some((b) => /no line for which limit allowed it/.test(b)));
  const all2 = copy(M);
  for (const l of all2.lines) {
    const d = l.data as Record<string, any>;
    if (l.kind === 'limits') d.inForce.perDayInr = d.applied.perDayInr = 9e6;
    if (l.kind === 'allowed') d.tests[2].most = 9e6;
    if (recordOf('OPS_ACTED_ALONE')(l)) d.event.limits.perDayInr = 9e6;
  }
  const whole = await rebuild(all2);
  ok('one rebuilt so that every line agrees shows only against the digest you were sent, as the receipt says', check(whole).code === 0 && /compare the digest/.test(check(whole).out) && check(whole, M.digest).broken.some((b) => /not the one you were sent/.test(b)) && M.notProved.some((t) => /Only the digest covers them/.test(t)));

  // ---------- a move's client copy ----------
  const cm = copyOf(m1);
  const cmc = check(cm, M.digest);
  const mt = JSON.stringify(cm);
  const own = fleet.find((m) => m.id === p1.actions.find((a) => a.id === ids1[0])!.sid)!;
  ok('a move’s client copy passes with the same digest', cmc.code === 0 && cm.digest === M.digest, cmc.out);
  ok('it holds no amount, no limit and nobody’s name', !/₹|Inr"|Asha|Ann Pinto/.test(mt), mt.match(/₹[^"]*|"[^"]*Inr"/)?.[0]);
  ok('nor the other moves in the plan, their shipments or their clients', fleet.every((m) => m.id === own.id || (!mt.includes(m.id) && !mt.includes(m.plan.ref))) && Object.values(CLIENT).every((c) => c.id === own.plan.clientId || !mt.includes(c.name)));
  ok('it still says what was ordered, why, what the twin showed and who decided', (['about', 'reason', 'twin', 'mode', 'decision', 'done'] as LineKind[]).every((k) => cm.lines.some((l) => l.kind === k && l.data)), cm.lines.filter((l) => !l.data).map((l) => `${l.kind}: ${l.leftOut}`).join('\n'));
  ok('a person’s name and reason stay with us', !/Ann Pinto|asked us not to/.test(JSON.stringify(copyOf(await moveReceipt(p3.id, p3.actions[1].id, moveIn())))));

  // ---------- when there is none ----------
  ok('nothing is made for a booking or a move that is not there', /no such booking/.test(await said(() => bookingReceipt('x', bookIn()))) && /no such move/.test(await said(() => moveReceipt(p1.id, 'x', moveIn()))));
  const strip = (type: string, f: (e: any) => any) => ({ ...moveIn(), events: moveIn().events.flatMap((e) => (e.type === type ? f(e) : [e])) });
  ok('nor for a move ordered alone before the room had a ceiling, or before it recorded its limits', /before the ops room had a ceiling/.test(await said(() => moveReceipt(p1.id, ids1[0], strip('OPS_ACTED_ALONE', (e) => [{ ...e, limits: { ...e.limits, perDayInr: undefined } }])))) && /recorded the limits/.test(await said(() => moveReceipt(p1.id, ids1[0], strip('OPS_ACTED_ALONE', () => [])))));
  ok('nor on a history that no longer matches its seals', /does not match its seals/.test(await said(() => { const x = moveIn(); const s = x.shipments.get(own.id)!; return moveReceipt(p1.id, ids1[0], { ...x, shipments: new Map([...x.shipments, [own.id, { ...s, events: s.events.map((e, i) => (i === 2 ? { ...e, actor: 'x' } : e)) } as ShipmentState]]) }); })));
  ok('making one writes nothing and changes neither gate’s reading', projectBookings(log).proposals.size === N + 4 && spentAlone(roomLog(), TN) === together);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
done();
