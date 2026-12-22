// "Start here" (#544): asks what the person does and remembers it, so the guide's tours and the Academy's tracks
// come in the order that suits them. Used by the guided demo and the Academy.
import { useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { isTourRole, myTourRole, TOUR_ROLES, type TourRole } from '@/kernel/tourroles';
import { cx } from './bits';

const KEY = (me: string) => `fourpl-tour-role:${me}`;
const readLocal = (me: string): TourRole | undefined => {
  try {
    const v = localStorage.getItem(KEY(me));
    return isTourRole(v) ? v : undefined;
  } catch {
    return undefined;
  }
};

/**
 * The person's role for tours: their latest TOUR_ROLE_SET event, else the copy in this browser (a viewer cannot
 * write events, and an event written in one workspace is not seen in the other).
 */
export function useTourRole(): [TourRole | undefined, (r: TourRole) => Promise<void>] {
  const k = useKernel();
  const [local, setLocal] = useState<TourRole | undefined>(() => readLocal(k.me));
  const fromLog = myTourRole(k.events, k.me)?.role;
  const set = async (r: TourRole) => {
    setLocal(r);
    try {
      localStorage.setItem(KEY(k.me), r);
    } catch {
      /* storage unavailable */
    }
    if (k.can('TOUR_ROLE_SET') && fromLog !== r) await k.record({ type: 'TOUR_ROLE_SET', role: r }, 'tours', `${k.me}:${Date.now()}`);
  };
  return [fromLog ?? local, set];
}

/** The role picker: four buttons, the chosen one marked. */
export function StartHere({ role, onPick, compact }: { role?: TourRole; onPick: (r: TourRole) => void; compact?: boolean }) {
  return (
    <section aria-label="Start here" className={cx('rounded-[5px] border border-line bg-raise', compact ? 'px-3 py-2' : 'px-3 py-2.5')}>
      <h2 className="text-[13px] font-semibold">Start here</h2>
      <p className="text-[12.5px] text-muted">What do you do? The tours and lessons are put in the order that suits your work, and your path (the apps in the bar on the left) follows it unless you or an admin chose one. You can change it at any time.</p>
      <div className="mt-1.5 grid gap-1.5 sm:grid-cols-2 xl:grid-cols-4" role="radiogroup" aria-label="Your role">
        {TOUR_ROLES.map((r) => (
          <button
            key={r.id}
            role="radio"
            aria-checked={role === r.id}
            onClick={() => onPick(r.id)}
            className={cx('rounded-[5px] border px-2.5 py-1.5 text-left hover:border-ai', role === r.id ? 'border-ai bg-aibg' : 'border-line bg-panel')}
          >
            <div className="text-[13px] font-semibold">{r.label}</div>
            <div className="text-[12px] leading-[1.35] text-muted">{r.blurb}</div>
          </button>
        ))}
      </div>
    </section>
  );
}
