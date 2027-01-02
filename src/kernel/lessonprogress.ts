// Lesson progress (#2123): the projection the kernel reads on every screen, kept apart from the Academy
// lesson engine in kernel/academy.ts so the engine (practice cases, lesson planning) loads on demand
// with the Academy screens and the start-lesson action instead of downloading with the first screen.
import type { Facts, LessonEvent } from './academy';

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
