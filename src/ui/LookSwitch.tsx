import { lazy, Suspense, useState } from 'react';
import { Chevron } from './bits';

const LookMenu = lazy(() => import('./LookMenu'));

/** The look and the light or dark setting (#1506), in the top bar; on a phone only its sign, beside the search box, so the bar keeps its rows. The menu and its pictures load when it is opened. */
export function LookSwitch() {
  const [open, setOpen] = useState(false);
  return (
    <div data-look-switch className="relative max-sm:absolute max-sm:right-3 max-sm:top-1.5">
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} title="How the app looks: five looks, light or dark" className="flex h-7 items-center gap-1 rounded-[4px] border border-line px-2.5 text-[12.5px] font-medium hover:bg-hover max-sm:w-7 max-sm:justify-center max-sm:px-0">
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" className="sm:hidden">
          <circle cx="7" cy="7" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
          <path d="M7 1.500a5.500 5.500 0 0 1 0 11z" fill="currentColor" />
        </svg>
        <span className="max-sm:sr-only">Look</span>
        <Chevron open className="-mr-0.5 max-sm:hidden" />
      </button>
      {open && (
        <Suspense fallback={null}>
          <LookMenu onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </div>
  );
}
