// The Academy (#542): the track definitions are sound, the practice case is the same for every learner and only
// written in the sandbox, step checks pass only after the real action, and progress is projected from the events.
import { ok, done } from './_ok';
import { currentStep, eventsSince, findLesson, lessonCompleted, nextAttempt, openAttempt, planLessonStart, projectLessons, stepDone, stepPasses, teamProgress, trackStanding, txt, type LessonCtx } from '../../src/kernel/academy';
import { lessonErrors } from '../../src/kernel/academycheck';
import { TRACKS } from '../../src/kernel/lessons';
import { FIRST_DAY } from '../../src/kernel/lessons/firstday';
import { glossaryErrors, splitTerms, termFor } from '../../src/kernel/glossary';
import { project } from '../../src/kernel/projector';
import { deriveExceptions } from '../../src/kernel/rules';
import { noticesDue } from '../../src/kernel/client';
import type { KernelEvent } from '../../src/kernel/types';

const NOW = Date.UTC(2026, 11, 19, 8, 0);
const H = 3600_000;

// definitions
ok('every track is sound', lessonErrors(TRACKS).length === 0, lessonErrors(TRACKS).join('; '));
ok('the first track has the four lessons the issue asks for', FIRST_DAY.lessons.map((l) => l.id).join() === 'fd-find,fd-timeline,fd-exception,fd-update');
ok('lessonErrors catches a step with no check', lessonErrors([{ ...FIRST_DAY, lessons: [{ ...FIRST_DAY.lessons[0], steps: [{ id: 'a', do: 'x', hint: 'y' }] }] }]).some((e) => e.includes('no check')));
ok('lessonErrors catches duplicate lesson ids', lessonErrors([FIRST_DAY, { ...FIRST_DAY, id: 'other' }]).some((e) => e.includes('used twice')));
ok('lessonErrors catches an unknown glossary term', lessonErrors([{ ...FIRST_DAY, blurb: 'See [[flux capacitor]]' }]).some((e) => e.includes('flux capacitor')));
ok('glossary links split into parts', splitTerms('The [[ETA]] and [[the receipt|LR]].').filter((p) => p.term).map((p) => p.term!.term).join() === 'ETA,LR');
ok('glossary finds other names', termFor('proof of delivery')?.term === 'POD' && termFor('demurrage') != null && termFor('TDS') != null && termFor('incoterm') != null);
ok('an unknown term is reported', glossaryErrors('[[ETA]] [[zzz]]').join() === 'zzz');

// the practice case
const lesson = FIRST_DAY.lessons[2];
const plan = (learner: string, attempt: number, now = NOW, canSimulate = true) => planLessonStart(lesson, FIRST_DAY.id, { learner, lessonId: lesson.id, attempt, now, canSimulate });
const a = plan('u1', 1);
const b = plan('u1', 1);
ok('refused outside the sandbox, with nothing written', !plan('u1', 1, NOW, false).ok);
if (!a.ok || !b.ok) throw new Error('lesson start refused in the sandbox');
ok('the same input gives the same case, event for event', JSON.stringify(a.events) === JSON.stringify(b.events));
const c = plan('u2', 1);
const later = plan('u1', 2, NOW + 3 * 24 * H);
if (!c.ok || !later.ok) throw new Error('refused');
ok('another learner gets the same case under their own reference', c.facts.ref !== a.facts.ref && c.facts.carrier === a.facts.carrier && c.facts.from === a.facts.from && c.facts.delayH === a.facts.delayH);
ok('a new attempt is a fresh shipment', later.facts.shipmentId !== a.facts.shipmentId);
ok('the first event is LESSON_STARTED by the learner with the facts', a.events[0].type === 'LESSON_STARTED' && a.events[0].actor === 'u1' && (a.events[0] as unknown as { facts: { ref: string } }).facts.ref === a.facts.ref);
ok('no event is stamped live', a.events.every((e) => e.ws === undefined));
ok('set-up events are older than the start, so no check can count them', a.events.slice(1).every((e) => e.recordedAt < NOW));
ok('the practice shipment is not run by the simulator', (a.events.find((e) => e.type === 'SHIPMENT_CREATED') as Extract<KernelEvent, { type: 'SHIPMENT_CREATED' }>).plan.sim === undefined);

const ships = project(a.events, NOW);
const s = ships.get(String(a.facts.shipmentId))!;
ok('the case projects to a shipment on the road, about 20 hours late', !!s && s.status !== 'Delivered' && Math.abs(s.driftH - 20) < 0.5, s ? `${s.status} ${s.driftH}` : 'missing');
const excs = deriveExceptions(ships, a.events, NOW);
ok('the case raises the late-delivery exception the lesson names', excs.some((x) => x.id === a.facts.exceptionId && x.state === 'open'));
ok('a delay notice is due for the client', noticesDue(ships.values(), String(a.facts.clientId), []).some((d) => d.s.id === s.id));

// step checks
const ev = (o: Record<string, unknown>, t: number, actor = 'u1') => ({ id: `e${t}${o.type}`, aggregateId: 'x', shipmentId: a.facts.shipmentId, occurredAt: t, recordedAt: t, source: 'manual', actor, ...o }) as unknown as KernelEvent;
const ctx = (since: KernelEvent[], ui: LessonCtx['ui'] = { route: 'tower', selected: null }): LessonCtx => ({ me: 'u1', facts: a.facts, startedAt: NOW, since, ui });
const [openExc, ack, resolve] = lesson.steps;
ok('opening the screen passes only on that screen', !stepPasses(openExc, ctx([])) && stepPasses(openExc, ctx([], { route: 'exceptions', selected: null })));
ok('acknowledge does not pass before anything is done', !stepPasses(ack, ctx([])));
ok('acknowledging another shipment does not count', !stepPasses(ack, ctx([ev({ type: 'EXC_ACK', exceptionId: 'other', shipmentId: 'S0THER' }, NOW + 1)])));
ok('someone else acknowledging does not count', !stepPasses(ack, ctx([ev({ type: 'EXC_ACK', exceptionId: a.facts.exceptionId }, NOW + 1, 'u2')])));
ok('the learner acknowledging passes', stepPasses(ack, ctx([ev({ type: 'EXC_ACK', exceptionId: a.facts.exceptionId }, NOW + 1)])));
ok('acknowledging does not resolve', !stepPasses(resolve, ctx([ev({ type: 'EXC_ACK', exceptionId: a.facts.exceptionId }, NOW + 1)])));
ok('resolving passes', stepPasses(resolve, ctx([ev({ type: 'EXC_RESOLVE', exceptionId: a.facts.exceptionId, reason: 'CARRIER_CONFIRMED_NEW_ETA' }, NOW + 2)])));
const before = ev({ type: 'EXC_RESOLVE', exceptionId: a.facts.exceptionId }, NOW - 5);
ok('an action from before the lesson began is not counted', eventsSince([before], NOW).length === 0 && !stepPasses(resolve, ctx(eventsSince([before], NOW))));
const find = FIRST_DAY.lessons[0].steps[1];
ok('finding the shipment passes only when it is open', !stepPasses(find, ctx([], { route: 'shipments', selected: 'S-other' })) && stepPasses(find, ctx([], { route: 'shipments', selected: String(a.facts.shipmentId) })));
const delay = FIRST_DAY.lessons[1].steps[2];
const carrier = FIRST_DAY.lessons[1].steps[1];
ok('a question passes only on the right answer', !stepPasses(delay, ctx([])) && !stepPasses(delay, ctx([]), 'About 3 days') && stepPasses(delay, ctx([]), 'About 20 hours'));
ok('the carrier question offers the right carrier among four', carrier.ask!.choices(a.facts).length === 4 && carrier.ask!.choices(a.facts).includes(String(a.facts.carrier)) && stepPasses(carrier, ctx([]), String(a.facts.carrier)));
const approve = FIRST_DAY.lessons[3].steps[1];
ok('a weekly summary does not count as the delay notice', !stepPasses(approve, ctx([ev({ type: 'CLIENT_NOTICE_APPROVED', kind: 'weekly', clientId: 'KES' }, NOW + 1)])));
ok('approving the delay notice passes', stepPasses(approve, ctx([ev({ type: 'CLIENT_NOTICE_APPROVED', kind: 'delay', clientId: 'KES' }, NOW + 1)])));
ok('step text fills in the case', txt(find.do, a.facts).includes(String(a.facts.ref)));

// progress
const rec = (r: { e: Record<string, unknown> }, t: number, actor = 'u1') => ({ ...r.e, recordedAt: t, actor });
const started = { ...a.events[0] };
const log = [
  started,
  rec(stepDone('u1', lesson.id, 1, 'open-exceptions'), NOW + 60_000),
  rec(stepDone('u1', lesson.id, 1, 'ack'), NOW + 120_000),
  rec(stepDone('u1', lesson.id, 1, 'ack'), NOW + 130_000), // a repeat changes nothing
  rec(stepDone('u1', 'fd-find', 7, 'open-list'), NOW + 140_000), // an attempt that never started is ignored
];
let p = projectLessons(log as never);
let at = openAttempt(p, 'u1', lesson.id)!;
ok('an attempt in progress with its steps', !!at && at.done.size === 2 && at.done.get('ack')!.at === NOW + 120_000);
ok('the next step is resolve', currentStep(lesson, at)?.id === 'resolve');
ok('a step for an attempt that never started is ignored', !p.get('u1')!.has('fd-find'));
ok('the next attempt is 2', nextAttempt(p, 'u1', lesson.id) === 2 && nextAttempt(p, 'u2', lesson.id) === 1);
log.push(rec(stepDone('u1', lesson.id, 1, 'resolve'), NOW + 180_000), rec(lessonCompleted('u1', lesson.id, FIRST_DAY.id, 1, 180_000), NOW + 181_000));
p = projectLessons(log as never);
ok('completed: no open attempt, time taken kept', !openAttempt(p, 'u1', lesson.id) && p.get('u1')!.get(lesson.id)!.completed!.ms === 181_000);
ok('one lesson of four done, no badge yet', trackStanding(FIRST_DAY, p.get('u1')).done === 1 && trackStanding(FIRST_DAY, p.get('u1')).badgeAt === undefined);
// the other three lessons, done
let t = NOW + 200_000;
for (const l of FIRST_DAY.lessons.filter((x) => x.id !== lesson.id)) {
  const st = planLessonStart(l, FIRST_DAY.id, { learner: 'u1', lessonId: l.id, attempt: 1, now: t, canSimulate: true });
  if (!st.ok) throw new Error('refused');
  log.push({ ...st.events[0] });
  for (const s2 of l.steps) log.push(rec(stepDone('u1', l.id, 1, s2.id), (t += 30_000)));
  log.push(rec(lessonCompleted('u1', l.id, FIRST_DAY.id, 1, 0), (t += 1000)));
}
// a second go at a finished lesson keeps the first completion
const again = plan('u1', 2, t + 1000);
if (!again.ok) throw new Error('refused');
log.push({ ...again.events[0] });
p = projectLessons(log as never);
const stand = trackStanding(FIRST_DAY, p.get('u1'));
ok('every lesson done earns the badge', stand.done === 4 && stand.badgeAt === t);
ok('starting again opens a new attempt and keeps the badge', openAttempt(p, 'u1', lesson.id)?.attempt === 2 && trackStanding(FIRST_DAY, p.get('u1')).badgeAt === t);
log.push(rec(stepDone('u2', 'fd-find', 1, 'open-list'), NOW + 5), { ...(planLessonStart(FIRST_DAY.lessons[0], FIRST_DAY.id, { learner: 'u2', lessonId: 'fd-find', attempt: 1, now: NOW, canSimulate: true }) as { events: KernelEvent[] }).events[0] });
p = projectLessons(log as never);
const team = teamProgress(p, TRACKS);
ok('team progress lists each learner, most done first', team.length === 2 && team[0].learner === 'u1' && team[0].lessonsDone === 4 && team[1].lessonsDone === 0);
ok('findLesson finds a lesson and its place', findLesson(TRACKS, 'fd-update')?.index === 3 && !findLesson(TRACKS, 'nope'));
done();
