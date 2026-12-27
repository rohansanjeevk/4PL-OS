// The lesson bar (#542): while an Academy lesson is open it sits under the top bar on every screen. It opens with
// why the lesson matters, then gives one short step at a time with a hint and a "Show me" that opens the right
// screen and rings the control. A step ticks only when its check (kernel/academy.ts) sees it really done.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { currentStep, eventsSince, findLesson, lessonCompleted, openAttempt, stepDone, stepPasses, txt, type LessonCtx } from '@/kernel/academy';
import { useTracks } from './useTracks';
import { useUi, type Route } from './Shell';
import { Btn, cx } from './bits';
import { findTarget, press } from './guideTarget';
import { Spotlight } from './Spotlight';
import { Terms } from './Terms';

const waitFor = async (spec: string, ms = 3000) => {
  const t = Date.now();
  for (;;) {
    const el = findTarget(spec);
    if (el || Date.now() - t > ms) return el;
    await new Promise((r) => setTimeout(r, 100));
  }
};
const mins = (ms: number) => (ms < 60_000 ? 'under a minute' : `${Math.round(ms / 60_000)} min`);

export function LessonBar({ id, go, onExit }: { id: string; go: (r: Route) => void; onExit: () => void }) {
  const k = useKernel();
  const ui = useUi();
  const TRACKS = useTracks();
  const found = findLesson(TRACKS, id);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [hint, setHint] = useState(false);
  const [wrong, setWrong] = useState<string | null>(null);
  const [finishedHere, setFinishedHere] = useState(false);
  const written = useRef(new Set<string>());

  const attempt = found ? openAttempt(k.lessons, k.me, id) : undefined;
  const record = k.lessons.get(k.me)?.get(id);
  const since = useMemo(() => (attempt ? eventsSince(k.events, attempt.startedAt) : []), [k.events, attempt]);
  const step = found && attempt ? currentStep(found.lesson, attempt) : undefined;
  const ctx: LessonCtx | null = attempt ? { me: k.me, facts: attempt.facts, startedAt: attempt.startedAt, since, ui: { route: ui.route, selected: ui.selected } } : null;
  const passes = !!(step && ctx && !step.ask && stepPasses(step, ctx));

  // a fresh step starts with its hint folded
  useEffect(() => {
    setHint(false);
    setWrong(null);
  }, [step?.id, attempt?.attempt]);

  // tick a step that has been done, and complete the lesson after its last step; each write happens once
  useEffect(() => {
    if (!found || !attempt) return;
    const write = (key: string, f: () => Promise<void>) => {
      if (written.current.has(key)) return;
      written.current.add(key);
      f().catch((e) => {
        written.current.delete(key);
        setErr(String((e as Error)?.message ?? e));
      });
    };
    if (step && passes) {
      const r = stepDone(k.me, id, attempt.attempt, step.id);
      write(r.key, () => k.record(r.e, 'lesson', r.key));
    } else if (!step && attempt.completedAt == null) {
      const r = lessonCompleted(k.me, id, found.track.id, attempt.attempt, Date.now() - attempt.startedAt);
      setFinishedHere(true);
      write(r.key, () => k.record(r.e, 'lesson', r.key));
    }
  }, [found, attempt, step, passes, k, id]);

  if (!found) {
    return (
      <div className="border-b border-line bg-aibg px-3 py-2 text-[12.5px]" role="region" aria-label="Lesson">
        That lesson is no longer in the Academy.{' '}
        <button className="font-medium text-ai" onClick={onExit}>
          Close
        </button>
      </div>
    );
  }
  const { track, lesson, index } = found;
  const next = track.lessons[index + 1];
  const facts = attempt?.facts ?? {};

  const start = async () => {
    setBusy(true);
    setErr(null);
    try {
      setFinishedHere(false);
      await k.startLesson(lesson, track.id);
    } catch (e) {
      setErr(String((e as Error)?.message ?? e));
    } finally {
      setBusy(false);
    }
  };

  const showMe = async () => {
    if (!step?.show) return;
    const sh = step.show;
    if (sh.open === 'exception') {
      ui.select(null);
      ui.setExcSel(String(facts.exceptionId));
    }
    if (sh.route) go(sh.route as Route);
    if (sh.open === 'shipment') ui.select(String(facts.shipmentId));
    await new Promise((r) => setTimeout(r, 80));
    for (const c of sh.click ?? []) {
      press(await waitFor(c), c);
      await new Promise((r) => setTimeout(r, 120));
    }
    const target = txt(sh.target, facts);
    if (target) (await waitFor(target))?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };

  const answer = async (choice: string) => {
    if (!step || !ctx || !attempt) return;
    if (!stepPasses(step, ctx, choice)) {
      setWrong(choice);
      setHint(true);
      return;
    }
    setWrong(null);
    const r = stepDone(k.me, id, attempt.attempt, step.id, choice);
    written.current.add(r.key);
    try {
      await k.record(r.e, 'lesson', r.key);
    } catch (e) {
      written.current.delete(r.key);
      setErr(String((e as Error)?.message ?? e));
    }
  };

  const head = (
    <span className="tnum shrink-0 text-[11.5px] font-medium text-ai">
      Academy · {track.title} · lesson {index + 1} of {track.lessons.length}
    </span>
  );
  const exit = (
    <button className="px-1 text-[12px] text-muted hover:text-ink" onClick={onExit} aria-label="Close the lesson">
      Close
    </button>
  );
  const blocked = !k.canSimulate ? 'Lessons run in the sandbox, on simulated data. Switch to the sandbox with the Workspace switch at the top to practise.' : !k.canWrite || k.role === 'viewer' ? 'Your role can read but not change anything, so the hands-on steps cannot be done. Ask an admin for contributor access.' : null;

  // the narrated intro, or the end of a lesson just finished
  if (!attempt) {
    const justDone = finishedHere && record?.current.completedAt != null;
    const standing = track.lessons.every((l) => k.lessons.get(k.me)?.get(l.id)?.completed);
    return (
      <div className="border-b border-line bg-aibg px-3 py-2" role="region" aria-label="Lesson">
        <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
          <div className="min-w-0 flex-1 basis-[min(420px,100%)]">
            <div className="flex flex-wrap items-baseline gap-x-2">
              {head}
              <span className="text-[14px] font-semibold">{justDone ? `Lesson complete: ${lesson.title}` : lesson.title}</span>
            </div>
            {justDone ? (
              <div className="max-w-[110ch] text-[12.5px] leading-[1.45]" data-testid="lesson-complete">
                <span className="font-medium text-ok">✓ Done in {mins(record!.current.completedAt! - record!.current.startedAt)}.</span> <Terms text={txt(lesson.wrap, record!.current.facts)} />
                {standing && (
                  <div className="mt-1 font-medium text-ai" data-testid="badge-earned">
                    Track complete: you have earned the “{track.badge}” badge.
                  </div>
                )}
              </div>
            ) : (
              <div className="max-w-[110ch] text-[12.5px] leading-[1.45]">
                <span className="font-medium">Why it matters. </span>
                <Terms text={lesson.why} />
                <div className="mt-0.5 text-muted">
                  {lesson.steps.length} steps · about {lesson.minutes} min
                  {lesson.situation ? ' · sets up a practice case for you in the sandbox (simulated data)' : ''}
                  {record?.completed ? ` · you finished it before in ${mins(record.completed.ms)}` : ''}
                </div>
              </div>
            )}
            {blocked && <div className="mt-0.5 text-[12.5px] font-medium text-amber">{blocked}</div>}
            {err && <div className="mt-0.5 text-[12.5px] text-red">{err}</div>}
          </div>
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
            {justDone && next && (
              <Btn kind="solid" onClick={() => ui.openLesson(next.id)}>
                Next lesson: {next.title}
              </Btn>
            )}
            {justDone && (
              <Btn kind="line" onClick={() => (go('academy'), onExit())}>
                Back to the Academy
              </Btn>
            )}
            <Btn kind={justDone ? 'line' : 'solid'} disabled={busy || !!blocked} onClick={start}>
              {busy ? 'Setting up…' : justDone || record ? 'Start again' : 'Start the lesson'}
            </Btn>
            {exit}
          </div>
        </div>
      </div>
    );
  }

  const n = attempt.done.size;
  return (
    <>
      <div className="border-b border-line bg-aibg px-3 py-2" role="region" aria-label="Lesson">
        <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
          <div className="min-w-0 flex-1 basis-[min(420px,100%)]">
            <div className="flex flex-wrap items-baseline gap-x-2">
              {head}
              <span className="text-[14px] font-semibold">{lesson.title}</span>
              {facts.ref && <span className="mono text-[12px] text-muted">practice case {facts.ref} · simulated</span>}
            </div>
            {step ? (
              <>
                <div className="text-[13px]" data-testid="lesson-step">
                  <span className="tnum font-medium text-ai">
                    Step {Math.min(n + 1, lesson.steps.length)} of {lesson.steps.length}:
                  </span>{' '}
                  <Terms text={txt(step.do, facts)} />
                </div>
                {step.ask && (
                  <div className="mt-1 flex flex-wrap gap-1.5" role="group" aria-label="Choose an answer">
                    {step.ask.choices(facts).map((c) => (
                      <button key={c} onClick={() => answer(c)} className={cx('min-h-7 max-w-full rounded-control border px-2.5 py-1 text-left text-small [overflow-wrap:anywhere]', wrong === c ? 'border-red text-red' : 'border-line bg-raise hover:border-ai')}>
                        {c}
                      </button>
                    ))}
                  </div>
                )}
                {wrong && <div className="mt-0.5 text-[12.5px] text-red">Not quite. Have another look: the hint below shows where.</div>}
                {hint && (
                  <div className="mt-0.5 max-w-[110ch] text-[12.5px] leading-[1.45] text-muted" data-testid="lesson-hint">
                    <span className="font-medium text-ink">Hint. </span>
                    <Terms text={txt(step.hint, facts)} />
                  </div>
                )}
              </>
            ) : (
              <div className="text-[13px] text-ok">All steps done. Saving…</div>
            )}
            {(() => {
              const prev = [...lesson.steps].reverse().find((s) => attempt.done.has(s.id));
              return prev?.done && step ? (
                <div className="mt-0.5 text-[12px] text-ok">
                  ✓ <Terms text={txt(prev.done, facts)} />
                </div>
              ) : null;
            })()}
            {blocked && <div className="mt-0.5 text-[12.5px] font-medium text-amber">{blocked}</div>}
            {err && <div className="mt-0.5 text-[12.5px] text-red">{err}</div>}
          </div>
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
            {step?.show && (
              <Btn kind="solid" onClick={showMe}>
                Show me
              </Btn>
            )}
            {step && (
              <Btn kind="line" onClick={() => setHint((h) => !h)} aria-expanded={hint}>
                {hint ? 'Hide the hint' : 'Hint'}
              </Btn>
            )}
            <Btn kind="line" disabled={busy || !!blocked} onClick={start} title="Sets up a fresh practice case and begins the lesson again">
              {busy ? 'Setting up…' : 'Start again'}
            </Btn>
            <Btn kind="line" onClick={() => go('academy')}>
              Academy
            </Btn>
            {exit}
          </div>
        </div>
        <div className="mt-1.5 flex gap-1" aria-hidden>
          {lesson.steps.map((s) => (
            <span key={s.id} className={cx('h-1 flex-1 rounded-full', attempt.done.has(s.id) ? 'bg-ok' : s.id === step?.id ? 'bg-ai' : 'bg-line')} />
          ))}
        </div>
      </div>
      <Spotlight spec={step?.show?.target ? txt(step.show.target, facts) : undefined} k={n} />
    </>
  );
}
