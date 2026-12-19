import { useEffect, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { useUi, type Route } from './Shell';
import { Btn, cx } from './bits';
import { demoClear } from './demoBus';
import { tours, type GuideStep, type Tour } from './tours';
import { findTarget } from './guideTarget';

// The guide (#118): tours through every part of the OS. Each step opens a screen, clicks the tab it needs,
// draws a ring round the part it describes, and says what it is for. Progress is kept in this browser.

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

const waitFor = async (spec: string, ms = 3000) => {
  const t = Date.now();
  for (;;) {
    const el = findTarget(spec);
    if (el || Date.now() - t > ms) return el;
    await new Promise((r) => setTimeout(r, 100));
  }
};

/** The ring round the part a step is about. It follows the element as the page moves. */
function Spotlight({ spec, k }: { spec?: string; k: number }) {
  const [rect, setRect] = useState<DOMRect | null>(null);
  useEffect(() => {
    if (!spec) return void setRect(null);
    let scrolled = false;
    const tick = () => {
      const el = findTarget(spec);
      if (el && !scrolled) {
        el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        scrolled = true;
      }
      setRect(el ? el.getBoundingClientRect() : null);
    };
    tick();
    const id = setInterval(tick, 300);
    return () => clearInterval(id);
  }, [spec, k]);
  if (!rect || rect.width === 0) return null;
  const pad = 4;
  return (
    <div
      aria-hidden
      data-testid="guide-spotlight"
      className="pointer-events-none fixed z-[60] rounded-[6px] border-2 border-ai transition-all duration-200"
      style={{ left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: Math.min(rect.height + pad * 2, window.innerHeight - rect.top + pad), boxShadow: '0 0 0 4px rgba(99,102,241,0.18)' }}
    />
  );
}

/** A captioned walk through the OS. It drives the same apps anyone can use by hand. */
export function Demo({ go, onExit }: { go: (r: Route) => void; onExit: () => void }) {
  const k = useKernel();
  const ui = useUi();
  const all = tours(k);
  const [tourId, setTourId] = useState('story');
  const [i, setI] = useState(0);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [progress, setProgress] = useState<Progress>(readProgress);
  const [found, setFound] = useState<boolean | null>(null);
  const tour = all.find((t) => t.id === tourId) ?? all[0];
  const s: GuideStep = tour.steps[Math.min(i, tour.steps.length - 1)];
  const entered = useRef('');

  useEffect(() => {
    const key = `${tour.id}:${i}`;
    if (entered.current === key) return;
    entered.current = key;
    demoClear();
    // a shipment left open from an earlier step would cover what this one points at
    if (!(s.click ?? []).some((c) => c.includes('tbody tr'))) ui.select(null);
    go(s.route);
    s.enter?.();
    setFound(null);
    let stop = false;
    (async () => {
      await new Promise((r) => setTimeout(r, 60));
      for (const c of s.click ?? []) {
        const el = await waitFor(c);
        if (stop) return;
        el?.click();
        await new Promise((r) => setTimeout(r, 120));
      }
      if (s.target) {
        const el = await waitFor(s.target);
        if (!stop) setFound(!!el);
      }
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
  const next = all[all.indexOf(tour) + 1];

  return (
    <>
      <div className="border-b border-line bg-aibg px-3 py-2" role="region" aria-label="Guided demo">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="min-w-0 flex-1 basis-[420px]">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="tnum shrink-0 text-[11.5px] font-medium text-ai">
                {tour.title} · {i + 1} of {tour.steps.length}
              </span>
              <span className="text-[14px] font-semibold">{s.title}</span>
            </div>
            <div className="max-w-[110ch] text-[12.5px] leading-[1.45]">{s.body}</div>
            {s.status && <div className="mt-0.5 text-[12.5px] font-medium text-ai">{s.status}</div>}
            {s.try && (
              <div className={cx('mt-0.5 text-[12.5px]', s.try.done ? 'text-ok' : 'text-muted')} data-testid="guide-try">
                {s.try.done ? '✓ Done: ' : 'Try it: '}
                {s.try.label}
              </div>
            )}
            {s.target && found === false && <div className="mt-0.5 text-[12px] text-muted">The part this step describes is not on screen yet; it appears once there is data for it.</div>}
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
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
          <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-4" role="list" aria-label="Tours">
            {all.map((t) => {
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
            })}
          </div>
        )}
      </div>
      <Spotlight spec={found ? s.target : undefined} k={i} />
    </>
  );
}
