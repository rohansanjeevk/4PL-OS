// The Academy's Control tower, Road operations and Ocean and air tracks (#543, part A): the tracks are sound, every
// practice case is the same for every learner, only written in the sandbox and dated before the lesson starts, each
// case sets up the situation its lesson talks about, every question's answer is among its choices, and the steps
// that check an action pass only on the learner's own action.
import { ok, done } from './_ok';
import { planLessonStart, stepPasses, SITUATIONS, type Facts, type Lesson, type LessonCtx, type Track } from '../../src/kernel/academy';
import { lessonErrors } from '../../src/kernel/academycheck';
import { TRACKS } from '../../src/kernel/lessons';
import { TOWER } from '../../src/kernel/lessons/tower';
import { ROAD } from '../../src/kernel/lessons/road';
import { OCEAN_AIR } from '../../src/kernel/lessons/oceanair';
import { OPS_CASES } from '../../src/kernel/lessons/opscases';
import { termFor } from '../../src/kernel/glossary';
import { project } from '../../src/kernel/projector';
import { deriveExceptions } from '../../src/kernel/rules';
import { projectWeather, weatherView } from '../../src/kernel/weather';
import { boxes, dndHits, DEFAULT_TERMS } from '../../src/kernel/dnd';
import { docHits, projectDocs } from '../../src/kernel/docs';
import { landedCost } from '../../src/kernel/landed';
import { sources } from '../../src/kernel/sources';
import { decisionEvents, projectPlans } from '../../src/kernel/ops';
import { cartonHits, projectCounts } from '../../src/kernel/cartons';
import { labelsFor } from '../../src/kernel/cartonlabels';
import { projectOrders } from '../../src/kernel/orders';
import { lanesFor } from '../../src/kernel/lanes';
import type { KernelEvent } from '../../src/kernel/types';

const NOW = Date.UTC(2026, 11, 19, 8, 0);
const H = 3600_000;
const MINE: Track[] = [TOWER, ROAD, OCEAN_AIR];

// definitions
ok('every track is sound, the new ones included', lessonErrors(TRACKS).length === 0, lessonErrors(TRACKS).join('; '));
ok('the three tracks are in the Academy', MINE.every((t) => TRACKS.some((x) => x.id === t.id))); // by id: withNewLessons (#699) adds lessons to copies
ok('each track has 4 to 8 lessons', MINE.every((t) => t.lessons.length >= 4 && t.lessons.length <= 8), MINE.map((t) => `${t.id} ${t.lessons.length}`).join(', '));
ok('the practice cases are registered', Object.keys(OPS_CASES).every((n) => SITUATIONS[n] === OPS_CASES[n]));
ok('every lesson opens with why it matters and ends with a wrap', MINE.every((t) => t.lessons.every((l) => l.why.length > 80 && !!l.wrap)));
ok('every step has a hint and most lessons check a real action', MINE.every((t) => t.lessons.filter((l) => l.steps.some((s) => s.check && !/^open-/.test(s.id))).length >= t.lessons.length - 2));
ok('the terms the lessons need are in the glossary', ['severity', 'ops room', 'digital twin', 'landed cost', 'container', 'load securing', 'purchase order'].every((t) => !!termFor(t)));

// the practice cases
const start = (l: Lesson, t: Track, learner = 'u1', attempt = 1, now = NOW, canSimulate = true) => planLessonStart(l, t.id, { learner, lessonId: l.id, attempt, now, canSimulate });
const cases = new Map<string, { events: KernelEvent[]; facts: Facts }>();
for (const t of MINE)
  for (const l of t.lessons) {
    if (!l.situation) continue;
    const a = start(l, t);
    const b = start(l, t);
    const c = start(l, t, 'u2');
    ok(`${l.id}: refused outside the sandbox`, !start(l, t, 'u1', 1, NOW, false).ok);
    if (!a.ok || !b.ok || !c.ok) throw new Error(`${l.id}: refused in the sandbox`);
    ok(`${l.id}: the same input gives the same case`, JSON.stringify(a.events) === JSON.stringify(b.events));
    const sid = String(a.facts.shipmentId ?? a.facts.orderIds ?? '');
    ok(`${l.id}: another learner gets their own case`, !sid || (sid !== String(c.facts.shipmentId ?? c.facts.orderIds ?? '') && c.facts.ref !== a.facts.ref));
    const setup = a.events.slice(1);
    ok(`${l.id}: set-up events are simulated, older than the start and not live`, setup.every((e) => e.source === 'sim' && e.recordedAt < NOW && e.occurredAt < NOW + 1 && e.ws === undefined), setup.filter((e) => e.recordedAt >= NOW).map((e) => e.type).join());
    ok(`${l.id}: no practice shipment is run by the simulator, and each carries an LSN reference`, setup.filter((e) => e.type === 'SHIPMENT_CREATED').every((e) => e.type === 'SHIPMENT_CREATED' && !e.plan.sim && /^LSN-/.test(e.plan.ref)));
    ok(`${l.id}: the facts name the case`, /LSN-[0-9A-Z]{5}/.test(String(a.facts.ref)));
    for (const s of l.steps)
      if (s.ask) {
        const ch = s.ask.choices(a.facts);
        ok(`${l.id}/${s.id}: the right answer is among 2 to 4 choices`, ch.length >= 2 && ch.length <= 4 && ch.includes(s.ask.answer(a.facts)) && new Set(ch).size === ch.length, ch.join(' | '));
      }
    cases.set(l.id, { events: setup, facts: a.facts });
  }

const at = (id: string) => cases.get(id)!;
const shipsOf = (id: string) => project(at(id).events, NOW);

// what each case sets up
{
  const { events, facts } = at('ct-severity');
  const ex = deriveExceptions(project(events, NOW), events, NOW);
  const rank = { low: 0, medium: 1, high: 2, critical: 3 };
  const u = ex.find((x) => x.id === facts.urgentExc), o = ex.find((x) => x.id === facts.otherExc);
  ok('severity: both exceptions are open, the urgent one more severe', !!u && !!o && rank[u.severity] > rank[o.severity], `${u?.severity} ${o?.severity}`);
}
{
  const { events, facts } = at('ct-weather');
  const v = weatherView(projectWeather(events).values(), [], project(events, NOW).values(), NOW);
  ok('weather: the warning shows the practice truck due through it', v.some((x) => x.w.id === facts.warningId && x.due.some((d) => d.sid === facts.shipmentId)), JSON.stringify(v.map((x) => x.due.length)));
}
{
  const { events, facts } = at('ct-ops-room');
  const plans = projectPlans(events);
  const p = plans.find((x) => x.id === facts.planId)!;
  ok('ops room: the plan awaits a decision, with one move on the practice truck', !!p && !p.decided && p.actions.length === 1 && p.actions[0].sid === facts.shipmentId);
  const ships = project(events, NOW);
  const d = decisionEvents(p, [p.actions[0].id], ships, deriveExceptions(ships, events, NOW), 'u1', false, NOW + 1000);
  const ctx: LessonCtx = { me: 'u1', facts, startedAt: NOW, since: d.events, ui: { route: 'ops', selected: null } };
  ok('ops room: approving it passes the approve step', stepPasses(TOWER.lessons[2].steps[2], ctx) && d.events.some((e) => e.type === 'MITIGATION'));
  ok('ops room: someone else approving does not', !stepPasses(TOWER.lessons[2].steps[2], { ...ctx, me: 'u2' }));
}
{
  const { events, facts } = at('rd-orders');
  const p = projectOrders(events, new Map(), NOW);
  const ids = String(facts.orderIds).split('|');
  ok('orders: four open orders on a road lane, ready tomorrow', ids.every((id) => p.orders.get(id)?.status === 'Open' && p.orders.get(id)!.readyAt > NOW) && lanesFor('BHW', 'GGN', 'KES').some((l) => l.legs.every((g) => g.mode === 'road')));
}
{
  const { events, facts } = at('rd-labels');
  const s = project(events, NOW).get(String(facts.shipmentId))!;
  const { labels, source } = labelsFor(s, []);
  ok('labels: twelve pieces on the booking, not yet picked up', labels.length === 12 && source === 'booking' && s.status === 'Planned');
  const count = { id: 'c1', aggregateId: '_pieces', shipmentId: '_pieces', occurredAt: NOW + 1, recordedAt: NOW + 1, source: 'manual', actor: 'u1', type: 'PIECES_COUNTED', forShipment: s.id, at: 'pickup', expected: 12, counted: 11, missing: [labels[11].code], extra: [] } as KernelEvent;
  const hits = cartonHits(project(events, NOW), projectCounts([count]));
  ok('labels: a short count raises the exception the lesson names', hits.some((h) => h.shipmentId === s.id && h.rule === 'PIECES_SHORT') && String(facts.pieceExc).endsWith(':PIECES_SHORT:0'));
  const ctx: LessonCtx = { me: 'u1', facts, startedAt: NOW, since: [count], ui: { route: 'shipments', selected: s.id } };
  ok('labels: recording the count passes the count step', stepPasses(ROAD.lessons[3].steps[2], ctx) && !stepPasses(ROAD.lessons[3].steps[2], { ...ctx, since: [] }));
}
{
  const { events, facts } = at('rd-driver');
  const s = project(events, NOW).get(String(facts.shipmentId))!;
  ok('driver: delivered, with the driver’s proof on the shipment', s.status === 'Delivered' && s.events.some((e) => e.type === 'POD_CAPTURED' && e.signedBy === facts.signedBy));
}
{
  const { events, facts } = at('oa-booking');
  const s = shipsOf('oa-booking').get(String(facts.shipmentId))!;
  const disc = s.legs[0].milestones.find((m) => m.code === 'DISCHARGED')!;
  ok('booking: arrived, discharge due and not yet recorded', s.legs[0].milestones.find((m) => m.code === 'ARRIVED')?.act != null && disc.act == null && disc.plannedAt < NOW);
  ok('booking: vessel and container are the shipment’s own', s.legs[0].details.vessel === facts.vessel && s.legs[0].details.container === facts.container);
}
{
  const { events, facts } = at('oa-mismatch');
  const ships = project(events, NOW);
  const hits = docHits(ships, projectDocs(events));
  ok('mismatch: the attached bill of lading raises a document exception', hits.some((h) => h.shipmentId === facts.shipmentId && h.rule === 'DOC_MISMATCH'));
  const s = ships.get(String(facts.shipmentId))!;
  const l = landedCost(s, projectDocs(events).docs.get(s.id) ?? [], () => 50000, sources.duty, { live: false });
  ok('landed cost: the declared value is read, with estimated duties', l.goods?.amount === 48200 && l.goods.ccy === 'USD' && l.dutiesInr != null && l.dutiesInr > 0, JSON.stringify(l.goods));
}
{
  const { facts } = at('oa-docs');
  ok('air waybill: the sample document differs from the booking in one field', facts.diffCount === 1 && facts.diffField === 'Gross weight');
}
{
  const { events, facts } = at('oa-free-time');
  const ships = project(events, NOW);
  const bs = boxes(ships.values(), () => ({ ...DEFAULT_TERMS, detention: { freeDays: 5, perDay: 40, ccy: 'USD' } }), () => 1, new Map(), NOW, true);
  const b = bs.find((x) => x.shipmentId === facts.shipmentId);
  ok('free time: in the terminal and already charging', b?.phase === 'in terminal' && (b.daysToCharge ?? 1) < 0 && (b.demurrage?.chargeableDays ?? 0) >= 2, JSON.stringify(b?.demurrage));
  ok('free time: the exception the lesson names is raised', dndHits(bs, NOW).some((h) => `exc:${h.shipmentId}:${h.rule}:${h.hit.legSeq}` === facts.exceptionId));
  const ack = { id: 'a', aggregateId: 'x', shipmentId: facts.shipmentId, occurredAt: NOW + 1, recordedAt: NOW + 1, source: 'manual', actor: 'u1', type: 'EXC_ACK', exceptionId: facts.exceptionId } as unknown as KernelEvent;
  const step = OCEAN_AIR.lessons[3].steps[3];
  ok('free time: acknowledging it passes, another exception does not', stepPasses(step, { me: 'u1', facts, startedAt: NOW, since: [ack], ui: { route: 'exceptions', selected: null } }) && !stepPasses(step, { me: 'u1', facts, startedAt: NOW, since: [{ ...ack, exceptionId: 'exc:other' } as KernelEvent], ui: { route: 'exceptions', selected: null } }));
}

// a check passes only on the learner's own action of the right kind
const ev = (facts: Facts, o: Record<string, unknown>, actor = 'u1') => ({ id: `e${String(o.type)}`, aggregateId: 'x', shipmentId: facts.shipmentId ?? '_x', occurredAt: NOW + 5, recordedAt: NOW + 5, source: 'manual', actor, ...o }) as unknown as KernelEvent;
const probe: [string, number, (f: Facts) => Record<string, unknown>][] = [
  ['ct-severity', 2, (f) => ({ type: 'EXC_ACK', exceptionId: f.urgentExc })],
  ['ct-severity', 3, (f) => ({ type: 'EXC_ASSIGN', exceptionId: f.otherExc, assignee: 'u1' })],
  ['ct-escalate', 1, () => ({ type: 'AI_DRAFT', exceptionId: 'x', kind: 'escalation', subject: 's', to: [], promptVersion: '1' })],
  ['ct-weather', 2, () => ({ type: 'WEATHER_WARNING_SET', shipmentId: '_wx', warning: { id: 'wx-1' } })],
  ['ct-twin', 2, () => ({ type: 'WORLD_EVENT', shipmentId: '_world', overlay: {} })],
  ['rd-orders', 2, () => ({ type: 'ORDER_CREATED', order: {} })],
  ['rd-trips', 1, (f) => ({ type: 'TRIP_APPROVED', loadId: 'L1', stops: [{ destination: 'GGN', orderIds: [String(f.orderIds).split('|')[0]] }] })],
  ['rd-docs', 1, (f) => ({ type: 'DOCUMENT_GENERATED', shipmentId: '_docs', forShipment: f.shipmentId, kind: 'LR', version: 1, number: 'LR-1', missing: [] })],
  ['oa-booking', 3, () => ({ type: 'MILESTONE', classifier: 'ACT', code: 'DISCHARGED', legSeq: 1, at: NOW })],
  ['oa-docs', 1, () => ({ type: 'DOC_ATTACHED', doc: {} })],
  ['oa-mismatch', 2, () => ({ type: 'DOC_MISMATCH_DECIDED', docId: 'd', field: 'grossWeightKg', right: 'booking' })],
];
for (const [id, n, make] of probe) {
  const lesson = MINE.flatMap((t) => t.lessons).find((l) => l.id === id)!;
  const step = lesson.steps[n];
  const facts = cases.get(id)?.facts ?? {};
  const ctx = (since: KernelEvent[]): LessonCtx => ({ me: 'u1', facts, startedAt: NOW, since, ui: { route: 'tower', selected: null } });
  ok(`${id}/${step.id}: passes on the learner's action only`, !!step.check && !stepPasses(step, ctx([])) && stepPasses(step, ctx([ev(facts, make(facts))])) && !stepPasses(step, ctx([ev(facts, make(facts), 'u2')])));
}
// the loading lesson: a securing tick counts only on the load planned from the case's orders
{
  const { facts } = at('rd-loading');
  const [plan, , secure] = ROAD.lessons[2].steps.slice(1);
  const planned = ev(facts, { type: 'LOAD_PLANNED', load: { id: 'L9', orderIds: [String(facts.orderIds).split('|')[1]] } });
  const tick = (loadId: string) => ev(facts, { id: `t${loadId}`, type: 'SECURING_TICKED', loadId, item: 'k', done: true });
  const ctx = (since: KernelEvent[]): LessonCtx => ({ me: 'u1', facts, startedAt: NOW, since, ui: { route: 'orders', selected: null } });
  ok('loading: planning a load from the orders passes', stepPasses(plan, ctx([planned])) && !stepPasses(plan, ctx([ev(facts, { type: 'LOAD_PLANNED', load: { id: 'L8', orderIds: ['Oother'] } })])));
  ok('loading: a tick on that load passes, a tick on another does not', stepPasses(secure, ctx([planned, tick('L9')])) && !stepPasses(secure, ctx([planned, tick('L7')])));
}
// the screens the open-screen steps name
ok('opening a screen passes only on that screen', MINE.every((t) => t.lessons.every((l) => l.steps.filter((s) => s.id.startsWith('open-')).every((s) => !stepPasses(s, { me: 'u1', facts: {}, startedAt: NOW, since: [], ui: { route: 'academy', selected: null } })))));
// a lesson started at any minute sets up the same situation (the simulator rounds start times to 15 minutes)
for (const odd of [7 * 60_000 + 13_000, 11 * 60_000, 52 * 60_000 + 1]) {
  const t = NOW + odd;
  const ft = start(OCEAN_AIR.lessons[3], OCEAN_AIR, 'u1', 1, t);
  const bk = start(OCEAN_AIR.lessons[0], OCEAN_AIR, 'u1', 1, t);
  const pk = start(ROAD.lessons[3], ROAD, 'u1', 1, t);
  if (!ft.ok || !bk.ok || !pk.ok) throw new Error('refused');
  const fs = project(ft.events.slice(1), t).get(String(ft.facts.shipmentId))!;
  const bs = project(bk.events.slice(1), t).get(String(bk.facts.shipmentId))!;
  const ps = project(pk.events.slice(1), t).get(String(pk.facts.shipmentId))!;
  const disc = (s: typeof fs) => s.legs[0].milestones.find((m) => m.code === 'DISCHARGED')!;
  ok(`started at +${Math.round(odd / 1000)} s: the container is discharged and in the terminal`, disc(fs).act != null && fs.legs[1].milestones[0].act == null);
  ok(`started at +${Math.round(odd / 1000)} s: the booking's discharge is still to record`, disc(bs).act == null && bs.legs[0].milestones.find((m) => m.code === 'ARRIVED')!.act != null);
  ok(`started at +${Math.round(odd / 1000)} s: the truck is not yet picked up`, ps.status === 'Planned');
  ok(`started at +${Math.round(odd / 1000)} s: nothing is dated after the start`, [...ft.events, ...bk.events, ...pk.events].slice(1).every((e) => e.recordedAt < t || e.type === 'LESSON_STARTED'));
}
ok('a later attempt is a fresh case', (() => {
  const l = OCEAN_AIR.lessons[3];
  const a = start(l, OCEAN_AIR), b = start(l, OCEAN_AIR, 'u1', 2, NOW + 2 * H);
  return a.ok && b.ok && a.facts.shipmentId !== b.facts.shipmentId;
})());
done();
