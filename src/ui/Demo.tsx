import { useEffect, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { useUi, type Route } from './Shell';
import { Btn, cx } from './bits';
import { demoClear } from './demoBus';
import { tours, type GuideStep, type Tour } from './tours';
import { findTarget, press } from './guideTarget';
import { Spotlight } from './Spotlight';
import { findLesson } from '@/kernel/academy';
import { TRACKS } from '@/kernel/lessons';
import { orderApps, orderAreas, TOUR_ROLES } from '@/kernel/tourroles';
import { APP_TOURS, toursFor, type AppTour } from './apptours';
import { StartHere, useTourRole } from './StartHere';
import { Terms } from './Terms';

// The guide (#118): tours through every part of the OS. Each step opens a screen, clicks the tab it needs,
// draws a ring round the part it describes, and says what it is for. Progress is kept in this browser.
// "Start here" (#544) asks the person's role and orders the tours for it: the longer tours by area, then one short
// tour per app (apptours.ts).

const KEY = 'fourpl-guide-progress';
type Progress = Record<string, { seen: number; done?: boolean }>;
const readProgress = (): Progress => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Progress;
  } catch {
    return {};
  }
};
const saveProgress = (p: Progress) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage unavailable */
  }
};

/** Looks for a step's parts, up to 3 s for each. Where the screen has said for a second that it has no data (the step's
 *  `empty` note), it stops at once: three parts looked for in turn kept a person waiting over 6 s for the note (#879). */
const looker = (empty?: string) => {
  let since = 0;
  return async (spec: string, ms = 3000) => {
    const t = Date.now();
    for (;;) {
      const el = findTarget(spec);
      if (el) return el;
      since = empty && findTarget(empty) ? since || Date.now() : 0;
      if (Date.now() - t > ms || (since && Date.now() - since > 1000)) return null;
      await new Promise((r) => setTimeout(r, 100));
    }
  };
};

/** Where the guide is with a step: still looking for its part, on it, on the note that stands in for it until there is
 *  data, or unable to find either. The browser tests read it from `data-step`. */
type Found = 'looking' | 'found' | 'empty' | 'missing';

/** A captioned walk through the OS. It drives the same apps anyone can use by hand. */
export function Demo({ go, onExit, onLesson, initial }: { go: (r: Route) => void; onExit: () => void; onLesson?: (lessonId: string) => void; initial?: string }) {
  const k = useKernel();
  const ui = useUi();
  const [role, setRole] = useTourRole();
  const areas = toursFor(k.teamKind, orderAreas(tours(k), role));
  const apps: AppTour[] = toursFor(k.teamKind, orderApps(APP_TOURS, role));
  const all: Tour[] = [...areas, ...apps];
  const [tourId, setTourId] = useState(() => (initial && all.some((t) => t.id === initial) ? initial : 'story'));
  const [i, setI] = useState(0);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [progress, setProgress] = useState<Progress>(readProgress);
  const [result, setResult] = useState<{ step: string; at: Found } | null>(null);
  const tour = all.find((t) => t.id === tourId) ?? all[0];
  const s: GuideStep = tour.steps[Math.min(i, tour.steps.length - 1)];
  const entered = useRef('');
  const found: Found = result?.step === `${tour.id}:${i}` ? result.at : 'looking';

  useEffect(() => {
    const key = `${tour.id}:${i}`;
    if (entered.current === key) return;
    entered.current = key;
    demoClear();
    // a shipment left open from an earlier step would cover what this one points at
    if (!(s.click ?? []).some((c) => c.includes('tbody tr'))) ui.select(null);
    go(s.route);
    s.enter?.();
    setResult(null);
    let stop = false;
    const waitFor = looker(s.empty);
    (async () => {
      await new Promise((r) => setTimeout(r, 60));
      for (const c of s.click ?? []) {
        const el = await waitFor(c);
        if (stop) return;
        press(el, c);
        await new Promise((r) => setTimeout(r, 120));
      }
      const ok = !s.target || !!(await waitFor(s.target));
      if (!stop) setResult({ step: key, at: ok ? 'found' : s.empty && findTarget(s.empty) ? 'empty' : 'missing' });
    })();
    setProgress((p) => {
      const n = { ...p, [tour.id]: { seen: Math.max(p[tour.id]?.seen ?? 0, i + 1), done: p[tour.id]?.done || i === tour.steps.length - 1 } };
      saveProgress(n);
      return n;
    });
    return () => {
      stop = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tour.id, i]);
  useEffect(() => demoClear, []);

  const startTour = (t: Tour) => {
    entered.current = '';
    setTourId(t.id);
    setI(0);
    setPicking(false);
  };
  // an app tour leads to the next app's tour; a tour by area to the next tour by area
  const isApp = (apps as Tour[]).includes(tour);
  const run: Tour[] = isApp ? apps : areas;
  const next = run[run.indexOf(tour) + 1];
  const roleLabel = TOUR_ROLES.find((r) => r.id === role)?.label;
  const pickRole = (r: Parameters<typeof setRole>[0]) => void setRole(r).catch(() => undefined);
  const card = (t: Tour) => {
    const p = progress[t.id];
    return (
      <button key={t.id} role="listitem" onClick={() => startTour(t)} className={cx('rounded-[5px] border px-3 py-2 text-left hover:border-ai', t.id === tour.id ? 'border-ai bg-panel' : 'border-line bg-raise')}>
        <div className="flex items-baseline gap-2">
          <span className="text-[13px] font-semibold">{t.title}</span>
          <span className={cx('ml-auto shrink-0 text-[11px]', p?.done ? 'text-ok' : 'text-muted')}>{p?.done ? 'Done' : p ? `${p.seen} of ${t.steps.length} seen` : `${t.steps.length} steps`}</span>
        </div>
        <div className="mt-0.5 text-[12px] leading-[1.4] text-muted">{t.blurb}</div>
      </button>
    );
  };
  // a step may name its own lesson (#699); the tour's last step offers the lesson that practises the same ground
  const stepLesson = s.lesson ?? (i === tour.steps.length - 1 ? tour.lesson : undefined);
  const practise = stepLesson && onLesson ? findLesson(TRACKS, stepLesson) : undefined;

  return (
    <>
      <div className="border-b border-line bg-aibg px-3 py-2" role="region" aria-label="Guided demo" data-step={found}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="min-w-0 flex-1 basis-[min(420px,100%)]">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="tnum shrink-0 text-[11.5px] font-medium text-ai">
                {tour.title} · {i + 1} of {tour.steps.length}
              </span>
              <span className="text-[14px] font-semibold">{s.title}</span>
            </div>
            <div className="max-w-[110ch] text-[12.5px] leading-[1.45]">
              <Terms text={s.body} />
            </div>
            {s.status && <div className="mt-0.5 text-[12.5px] font-medium text-ai">{s.status}</div>}
            {s.try && (
              <div className={cx('mt-0.5 text-[12.5px]', s.try.done ? 'text-ok' : 'text-muted')} data-testid="guide-try">
                {s.try.done ? '✓ Done: ' : 'Try it: '}
                {s.try.label}
              </div>
            )}
            {(found === 'empty' || found === 'missing') && <div className="mt-0.5 text-[12px] text-muted">The part this step describes is not on screen yet; it appears once there is data for it.</div>}
          </div>
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
            {s.action && !s.action.done && (
              <Btn busy={!!busy}
                kind="solid"
                disabled={busy || s.action.disabled}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await s.action!.run();
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {busy ? 'Working…' : s.action.label}
              </Btn>
            )}
            {!practise && isApp && i === tour.steps.length - 1 && tour.id !== 'app-academy' && (
              <Btn kind="line" onClick={() => go('academy')} title="Hands-on lessons on practice cases">
                Open the Academy
              </Btn>
            )}
            {practise && (
              <Btn kind="ai" onClick={() => onLesson!(practise.lesson.id)} title={`A hands-on lesson in the Academy: ${practise.track.title}`}>
                Practise it: {practise.lesson.title}
              </Btn>
            )}
            {!role && !picking && (
              <Btn kind="ai" onClick={() => setPicking(true)} title="Say what you do and the tours come in the order that suits you">
                Start here: choose your role
              </Btn>
            )}
            <Btn kind="line" onClick={() => setPicking((p) => !p)} aria-expanded={picking}>
              All tours
            </Btn>
            <Btn kind="line" disabled={i === 0} onClick={() => setI(i - 1)}>
              Back
            </Btn>
            {i < tour.steps.length - 1 ? (
              <Btn kind={s.action && !s.action.done ? 'line' : 'solid'} onClick={() => setI(i + 1)}>
                Next
              </Btn>
            ) : next ? (
              <Btn kind="solid" onClick={() => startTour(next)}>
                Next tour: {next.title}
              </Btn>
            ) : (
              <Btn kind="solid" onClick={onExit}>
                Finish
              </Btn>
            )}
            <button className="px-1 text-[12px] text-muted hover:text-ink" onClick={onExit} aria-label="Exit the guided demo">
              Exit
            </button>
          </div>
        </div>
        <div className="mt-1.5 flex gap-1" aria-hidden>
          {tour.steps.map((_, j) => (
            <button key={j} tabIndex={-1} onClick={() => setI(j)} className={cx('h-1 flex-1 rounded-full', j === i ? 'bg-ai' : j < i ? 'bg-ai opacity-50' : 'bg-line')} />
          ))}
        </div>
        {picking && (
          <div className="mt-2 space-y-2">
            <StartHere role={role} onPick={pickRole} compact />
            <div className="text-[12px] font-medium text-muted">Tours by area{roleLabel ? `, in order for ${roleLabel.toLowerCase()}` : ''}</div>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4" role="list" aria-label="Tours">
              {areas.map(card)}
            </div>
            <div className="text-[12px] font-medium text-muted">One short tour per app{roleLabel ? `, in order for ${roleLabel.toLowerCase()}` : ''}</div>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4" role="list" aria-label="Apps, one tour each">
              {apps.map(card)}
            </div>
          </div>
        )}
      </div>
      <Spotlight spec={found === 'found' ? s.target : found === 'empty' ? s.empty : undefined} k={i} />
    </>
  );
}
