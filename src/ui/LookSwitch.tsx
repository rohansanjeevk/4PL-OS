import { lazy, Suspense, useState } from 'react';
import { Chevron } from './bits';

const LookMenu = lazy(() => import('./LookMenu'));

/** The look and the light or dark setting (#1506), in the top bar. The menu and its pictures load when it is opened. */
export function LookSwitch() {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} title="How the app looks: five looks, light or dark" className="flex h-7 items-center gap-1 rounded-[4px] border border-line px-2.5 text-[12.5px] font-medium hover:bg-hover">
        Look
        <Chevron open className="-mr-0.5" />
      </button>
      {open && (
        <Suspense fallback={null}>
          <LookMenu onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </div>
  );
}
