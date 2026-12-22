// The Academy's lesson engine (#542). Pure: no React, no storage.
//
// A track is a list of lessons; a lesson opens with why it matters, may set up its own practice case in the
// sandbox from a fixed seed, and then asks for short hands-on steps. A step passes only when a check over what
// really happened since the lesson began says so (events by the learner, the screen they are on), or when the
// learner answers a question about what is on screen. Progress is three events: LESSON_STARTED (with the facts of
// the case it set up), LESSON_STEP_DONE and LESSON_COMPLETED; `projectLessons` reads them back.
//
// To add a track: write a `Track` in `kernel/lessons/<name>.ts` and add it to `TRACKS` in `kernel/lessons/index.ts`.
// `lessonErrors` (run by the tests) refuses duplicate ids, a step with no check or question, and glossary links
// to terms that do not exist. See docs/ARCHITECTURE.md, "Academy lessons".
import type { KernelEvent } from './types';
import { evtId, hash, H } from './ids';
import { makePlan, sampleLines } from './sim';
import { CLIENT, LOC, PARTIES, PARTY } from './ref';
import { excId } from './rules';
import { glossaryErrors } from './glossary';
import type { FamilyId } from './eventfamily';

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

export interface Attempt {
  attempt: number;
  trackId: string;
  startedAt: number;
  facts: Facts;
  done: Map<string, { at: number; answer?: string }>;
  completedAt?: number;
}
export interface LessonRecord {
  lessonId: string;
  /** the latest attempt: the one in progress, or the last one finished */
  current: Attempt;
  attempts: number;
  /** the first time it was completed, and how long that attempt took */
  completed?: { at: number; ms: number; attempt: number };
}
/** learner → lesson → record */
export type LessonProgress = Map<string, Map<string, LessonRecord>>;

/** Every learner's lessons, from the log. A step or completion for an attempt that never started is ignored. */
export function projectLessons(events: readonly { type: string; recordedAt: number; actor: string }[]): LessonProgress {
  const attempts = new Map<string, Attempt & { learner: string; lessonId: string }>();
  const k = (learner: string, lessonId: string, attempt: number) => `${learner}|${lessonId}|${attempt}`;
  const later: (LessonEvent & { recordedAt: number; actor: string })[] = [];
  for (const e0 of events) {
    if (e0.type !== 'LESSON_STARTED' && e0.type !== 'LESSON_STEP_DONE' && e0.type !== 'LESSON_COMPLETED') continue;
    const e = e0 as unknown as LessonEvent & { recordedAt: number; actor: string };
    if (typeof e.lessonId !== 'string' || typeof e.attempt !== 'number') continue;
    if (e.type === 'LESSON_STARTED') {
      const key = k(e.actor, e.lessonId, e.attempt);
      if (!attempts.has(key)) attempts.set(key, { learner: e.actor, lessonId: e.lessonId, attempt: e.attempt, trackId: e.trackId, startedAt: e.recordedAt, facts: e.facts ?? {}, done: new Map() });
    } else later.push(e);
  }
  for (const e of later) {
    const a = attempts.get(k(e.actor, e.lessonId, e.attempt));
    if (!a) continue;
    if (e.type === 'LESSON_STEP_DONE') {
      if (!a.done.has(e.stepId)) a.done.set(e.stepId, { at: e.recordedAt, answer: e.answer });
    } else if (e.type === 'LESSON_COMPLETED') a.completedAt = Math.min(a.completedAt ?? Infinity, e.recordedAt);
  }
  const out: LessonProgress = new Map();
  for (const a of attempts.values()) {
    const mine = out.get(a.learner) ?? new Map<string, LessonRecord>();
    out.set(a.learner, mine);
    const r = mine.get(a.lessonId);
    const { learner: _l, lessonId: _id, ...attempt } = a;
    if (!r) mine.set(a.lessonId, { lessonId: a.lessonId, current: attempt, attempts: 1 });
    else {
      r.attempts++;
      if (a.attempt > r.current.attempt) r.current = attempt;
    }
  }
  // the first completion, from every attempt
  for (const a of attempts.values()) {
    if (a.completedAt == null) continue;
    const r = out.get(a.learner)!.get(a.lessonId)!;
    if (!r.completed || a.completedAt < r.completed.at) r.completed = { at: a.completedAt, ms: a.completedAt - a.startedAt, attempt: a.attempt };
  }
  return out;
}

/** The number the next attempt at a lesson takes. */
export const nextAttempt = (p: LessonProgress, learner: string, lessonId: string) => (p.get(learner)?.get(lessonId)?.current.attempt ?? 0) + 1;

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

/** What is wrong with a set of tracks: for the tests, so a new track cannot ship broken. */
export function lessonErrors(tracks: Track[]): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  const sample: Facts = new Proxy({}, { get: () => 'x' }) as Facts;
  const texts = (where: string, ...ts: (Txt | undefined)[]) => {
    for (const t of ts) for (const g of glossaryErrors(txt(t, sample))) out.push(`${where}: “${g}” is not in the glossary`);
  };
  const trackIds = new Set<string>();
  for (const t of tracks) {
    if (trackIds.has(t.id)) out.push(`track ${t.id}: id used twice`);
    trackIds.add(t.id);
    if (!t.lessons.length) out.push(`track ${t.id}: no lessons`);
    texts(`track ${t.id}`, t.blurb);
    for (const l of t.lessons) {
      if (ids.has(l.id)) out.push(`lesson ${l.id}: id used twice`);
      ids.add(l.id);
      if (!l.why.trim()) out.push(`lesson ${l.id}: no reason why it matters`);
      if (!l.steps.length) out.push(`lesson ${l.id}: no steps`);
      if (l.situation && !SITUATIONS[l.situation]) out.push(`lesson ${l.id}: practice case ${l.situation} does not exist`);
      texts(`lesson ${l.id}`, l.why, l.wrap);
      const stepIds = new Set<string>();
      for (const s of l.steps) {
        if (stepIds.has(s.id)) out.push(`lesson ${l.id}, step ${s.id}: id used twice`);
        stepIds.add(s.id);
        if (!s.check && !s.ask) out.push(`lesson ${l.id}, step ${s.id}: no check and no question`);
        if (s.check && s.ask) out.push(`lesson ${l.id}, step ${s.id}: both a check and a question`);
        if (!txt(s.hint, sample).trim()) out.push(`lesson ${l.id}, step ${s.id}: no hint`);
        texts(`lesson ${l.id}, step ${s.id}`, s.do, s.hint, s.done);
      }
    }
  }
  return out;
}

// ---------- building blocks for checks ----------

/** An event of this type by the learner on the case's shipment, since the lesson began. */
export const didOnShipment = (c: LessonCtx, type: string, extra?: (e: KernelEvent) => boolean) =>
  c.since.some((e) => e.type === type && e.actor === c.me && e.shipmentId === c.facts.shipmentId && (!extra || extra(e)));
