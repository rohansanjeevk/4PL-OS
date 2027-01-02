// The Academy's lesson engine (#542). Pure: no React, no storage.
//
// A track is a list of lessons; a lesson opens with why it matters, may set up its own practice case in the
// sandbox from a fixed seed, and then asks for short hands-on steps. A step passes only when a check over what
// really happened since the lesson began says so (events by the learner, the screen they are on), or when the
// learner answers a question about what is on screen. Progress is three events: LESSON_STARTED (with the facts of
// the case it set up), LESSON_STEP_DONE and LESSON_COMPLETED; `projectLessons` reads them back.
//
// To add a track: write a `Track` in `kernel/lessons/<name>.ts` and add it to `TRACKS` in `kernel/lessons/index.ts`.
// `lessonErrors` in `kernel/academycheck.ts` (run by the tests) refuses duplicate ids, a step with no check or
// question, and glossary links to terms that do not exist; it lives apart so the glossary it reads stays off
// the first screen (#2123). See docs/ARCHITECTURE.md, "Academy lessons".
import type { KernelEvent } from './types';
import { evtId, hash, H } from './ids';
import { makePlan, sampleLines } from './sim';
import { CLIENT, LOC, PARTIES, PARTY } from './ref';
import { excId } from './rules';
import type { FamilyId } from './eventfamily';
import type { Attempt, LessonProgress, LessonRecord } from './lessonprogress';
export { nextAttempt, projectLessons, type Attempt, type LessonProgress, type LessonRecord } from './lessonprogress';

export type LessonEvent =
  | { type: 'LESSON_STARTED'; lessonId: string; trackId: string; attempt: number; facts: Facts }
  | { type: 'LESSON_STEP_DONE'; lessonId: string; attempt: number; stepId: string; answer?: string }
  | { type: 'LESSON_COMPLETED'; lessonId: string; trackId: string; attempt: number; ms: number };

/** Security-pack family of each LessonEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const LESSON_EVENT_FAMILY: Record<LessonEvent['type'], FamilyId> = {
  LESSON_STARTED: 'workspace',
  LESSON_STEP_DONE: 'workspace',
  LESSON_COMPLETED: 'workspace',
};

/** What a lesson's practice case set up: the shipment, its reference, the client, the right answers. */
export type Facts = Record<string, string | number>;
/** Lesson text: fixed, or worked out from the case's facts. Terms in `[[double brackets]]` link to the glossary. */
export type Txt = string | ((f: Facts) => string);
export const txt = (t: Txt | undefined, f: Facts): string => (t == null ? '' : typeof t === 'string' ? t : t(f));

/** What a step's check can see: what happened since the lesson began, and where the learner is. */
export interface LessonCtx {
  me: string;
  facts: Facts;
  startedAt: number;
  /** events recorded since the lesson began, in the current workspace; the case's own set-up events are older */
  since: KernelEvent[];
  ui: { route: string; selected: string | null };
}

export interface LessonStep {
  id: string;
  /** what to do, in one short sentence */
  do: Txt;
  /** a generous hint: where to click and what to look for */
  hint: Txt;
  /** where "Show me" takes the learner: a screen, tabs to click, the part to ring, and the case's shipment or exception to open */
  show?: { route?: string; click?: string[]; target?: Txt; open?: 'shipment' | 'exception' };
  /** passes only when the learner has really done it */
  check?: (c: LessonCtx) => boolean;
  /** or a question about what is on screen, with the right answer among the choices */
  ask?: { choices: (f: Facts) => string[]; answer: (f: Facts) => string };
  /** said once the step passes */
  done?: Txt;
}

export interface Lesson {
  id: string;
  title: string;
  /** why it matters, in plain words: the narrated intro */
  why: string;
  minutes: number;
  /** the practice case it sets up in the sandbox, by name in `SITUATIONS` */
  situation?: string;
  steps: LessonStep[];
  /** said when the lesson is complete */
  wrap: Txt;
}

export interface Track {
  id: string;
  title: string;
  blurb: string;
  /** the badge for finishing every lesson */
  badge: string;
  lessons: Lesson[];
  /** the guided demo's tour that introduces the same ground, if any */
  tour?: string;
}

// ---------- practice cases ----------

export interface SituationInput {
  learner: string;
  lessonId: string;
  attempt: number;
  now: number;
}
export interface Situation {
  events: KernelEvent[];
  facts: Facts;
}
export type SituationBuilder = (s: SituationInput) => Situation;

/** One seed for every practice case: every learner gets the same case, under their own reference. */
export const LESSON_SEED = 20261219;

const sim = (shipmentId: string, at: number, recordedAt = at) => ({ aggregateId: shipmentId, shipmentId, occurredAt: at, recordedAt, source: 'sim' as const, actor: 'sim' });

/**
 * A truck from Bhiwandi to Gurugram for Kestrel, picked up hours ago, that has broken down: the carrier's revised
 * arrival is `delayH` hours behind plan, so a "delivery running late" exception is open and a delay notice is due.
 * The shipment is not run by the simulator (no `plan.sim`), so nothing changes under the learner while they work.
 */
export function lateTruck(s: SituationInput, delayH = 20): Situation {
  let i = 0;
  let made = makePlan(0, LESSON_SEED, s.now, 0, s.now - 10 * H);
  while (made.plan.sim?.profile !== 'DOM_FTL_N' && i < 500) made = makePlan(++i, LESSON_SEED, s.now, 0, s.now - 10 * H);
  const key = `${s.learner}|${s.lessonId}|${s.attempt}`;
  const id = `S${hash(`lesson:${key}`).slice(0, 9).toUpperCase()}`;
  const ref = `LSN-${hash(`ref:${key}`).slice(0, 5).toUpperCase()}`;
  const plan = made.plan;
  const seed = plan.sim!.seed;
  plan.clientId = 'KES';
  plan.ref = ref;
  plan.refs = { ...plan.refs, PO: plan.refs.PO.replace(/^PO-[A-Z]+-/, 'PO-KES-'), 'Practice case': 'Academy' };
  plan.lines = sampleLines(seed, 'KES', plan.legs, plan.refs.PO);
  delete plan.sim;
  const leg = plan.legs[0];
  const events: KernelEvent[] = [{ ...sim(id, made.createdAt), id: evtId('sim', id, 'CREATED'), type: 'SHIPMENT_CREATED', plan }];
  const past = leg.milestones.filter((m) => m.plannedAt <= s.now - H);
  for (const m of past) {
    const at = m.plannedAt + 20 * 60_000;
    events.push({ ...sim(id, at, at + 15 * 60_000), id: evtId('sim', id, leg.seq, m.code, 'ACT'), type: 'MILESTONE', classifier: 'ACT', code: m.code, legSeq: leg.seq, at, locationId: m.locationId });
  }
  events.push({ ...sim(id, s.now - H), id: evtId('sim', id, 'DIS', 'BREAKDOWN'), type: 'DISRUPTION', kind: 'BREAKDOWN', legSeq: leg.seq, hours: delayH, note: 'Truck breakdown reported by the driver' });
  for (const m of leg.milestones.filter((x) => !past.includes(x)))
    events.push({ ...sim(id, s.now - 30 * 60_000), id: evtId('sim', id, leg.seq, m.code, 'EST'), type: 'MILESTONE', classifier: 'EST', code: m.code, legSeq: leg.seq, at: m.plannedAt + delayH * H, locationId: m.locationId, note: 'Vehicle breakdown reported; revised arrival' });
  const carrier = PARTY[leg.partyId]?.name ?? leg.partyId;
  const others = PARTIES.filter((p) => p.kind === 'road' && p.id !== leg.partyId).map((p) => p.name);
  return {
    events,
    facts: {
      shipmentId: id,
      ref,
      clientId: 'KES',
      client: CLIENT.KES?.name ?? 'Kestrel Home Appliances',
      clientShort: CLIENT.KES?.short ?? 'Kestrel',
      from: LOC[leg.from]?.name ?? leg.from,
      to: LOC[leg.to]?.name ?? leg.to,
      carrier,
      carrierChoices: [carrier, ...others.slice(0, 3)].sort().join('|'),
      delayH,
      exceptionId: excId(id, 'ETA_DRIFT', 0),
    },
  };
}

/** The practice cases lessons can name. Add a builder here; it must be deterministic for the same input. */
export const SITUATIONS: Record<string, SituationBuilder> = {
  'late-truck': (s) => lateTruck(s),
};

/**
 * What starting a lesson writes: LESSON_STARTED with the case's facts, and the case's events. Refused outside the
 * sandbox, because a practice case is simulated data and must never reach the live workspace.
 */
export function planLessonStart(
  lesson: Lesson,
  trackId: string,
  s: SituationInput & { canSimulate: boolean },
): { ok: true; events: KernelEvent[]; facts: Facts } | { ok: false; reason: string } {
  if (!s.canSimulate) return { ok: false, reason: 'Lessons run in the sandbox only: switch to the sandbox to practise.' };
  const build = lesson.situation ? SITUATIONS[lesson.situation] : undefined;
  if (lesson.situation && !build) return { ok: false, reason: `The practice case “${lesson.situation}” does not exist.` };
  const sit = build ? build(s) : { events: [], facts: {} };
  const started = {
    id: evtId('manual', 'lesson', s.learner, lesson.id, s.attempt, 'start'),
    aggregateId: `_lesson:${s.learner}`,
    shipmentId: '_lesson',
    occurredAt: s.now,
    recordedAt: s.now,
    source: 'manual',
    actor: s.learner,
    type: 'LESSON_STARTED',
    lessonId: lesson.id,
    trackId,
    attempt: s.attempt,
    facts: sit.facts,
  } as KernelEvent;
  return { ok: true, events: [started, ...sit.events], facts: sit.facts };
}

/** The event for a step passed or a lesson completed, for `k.record(e, 'lesson', key)`. */
export function stepDone(learner: string, lessonId: string, attempt: number, stepId: string, answer?: string) {
  const e: LessonEvent = { type: 'LESSON_STEP_DONE', lessonId, attempt, stepId, ...(answer ? { answer } : {}) };
  return { e, key: `${learner}:${lessonId}:${attempt}:${stepId}` };
}
export function lessonCompleted(learner: string, lessonId: string, trackId: string, attempt: number, ms: number) {
  const e: LessonEvent = { type: 'LESSON_COMPLETED', lessonId, trackId, attempt, ms: Math.max(0, Math.round(ms)) };
  return { e, key: `${learner}:${lessonId}:${attempt}:completed` };
}

// ---------- progress ----------

/** An attempt that has begun and is not finished, if any. */
export function openAttempt(p: LessonProgress, learner: string, lessonId: string): Attempt | undefined {
  const a = p.get(learner)?.get(lessonId)?.current;
  return a && a.completedAt == null ? a : undefined;
}

/** The first step of the lesson this attempt has not passed; undefined when every step has. */
export const currentStep = (lesson: Lesson, a: Attempt): LessonStep | undefined => lesson.steps.find((s) => !a.done.has(s.id));

/** Whether a step passes now. A question passes only on the right answer; a check only on what really happened. */
export function stepPasses(step: LessonStep, ctx: LessonCtx, answer?: string): boolean {
  if (step.ask) return answer != null && answer === step.ask.answer(ctx.facts);
  return !!step.check?.(ctx);
}

/** The events a check may look at: recorded since the lesson began. */
export const eventsSince = (events: readonly KernelEvent[], startedAt: number) => events.filter((e) => e.recordedAt >= startedAt);

export interface TrackStanding {
  done: number;
  of: number;
  /** the badge, once every lesson is complete: when it was earned */
  badgeAt?: number;
  /** minutes taken over the completed lessons */
  minutes: number;
}
export function trackStanding(track: Track, mine: Map<string, LessonRecord> | undefined): TrackStanding {
  let done = 0;
  let ms = 0;
  let last = 0;
  for (const l of track.lessons) {
    const c = mine?.get(l.id)?.completed;
    if (!c) continue;
    done++;
    ms += c.ms;
    last = Math.max(last, c.at);
  }
  return { done, of: track.lessons.length, badgeAt: done === track.lessons.length && done > 0 ? last : undefined, minutes: Math.round(ms / 60_000) };
}

/** The team's progress, for an admin: every learner seen in the log with their standing on each track. */
export function teamProgress(p: LessonProgress, tracks: Track[]): { learner: string; tracks: TrackStanding[]; lessonsDone: number; lastAt: number }[] {
  return [...p.entries()]
    .map(([learner, mine]) => {
      const tracksOut = tracks.map((t) => trackStanding(t, mine));
      let lastAt = 0;
      for (const r of mine.values()) lastAt = Math.max(lastAt, r.completed?.at ?? 0, r.current.startedAt, ...[...r.current.done.values()].map((d) => d.at));
      return { learner, tracks: tracksOut, lessonsDone: tracksOut.reduce((a, t) => a + t.done, 0), lastAt };
    })
    .sort((a, b) => b.lessonsDone - a.lessonsDone || b.lastAt - a.lastAt);
}

export function findLesson(tracks: Track[], lessonId: string): { track: Track; lesson: Lesson; index: number } | undefined {
  for (const track of tracks) {
    const index = track.lessons.findIndex((l) => l.id === lessonId);
    if (index >= 0) return { track, lesson: track.lessons[index], index };
  }
  return undefined;
}

// ---------- building blocks for checks ----------

/** An event of this type by the learner on the case's shipment, since the lesson began. */
export const didOnShipment = (c: LessonCtx, type: string, extra?: (e: KernelEvent) => boolean) =>
  c.since.some((e) => e.type === type && e.actor === c.me && e.shipmentId === c.facts.shipmentId && (!extra || extra(e)));
