// The sections of a long page (#826): a list down the side that jumps to each one and marks the one in view, in the
// look of the app's tabs (ui/paths.tsx), and a drop-down where the page has under
// 1080 px, such as beside an open drawer. It goes by the nearest container (container-type), not the window (#1170). The page stays one page, so a tour, a lesson
// or a search in the browser still finds everything on it.
import { useEffect, useState, type RefObject } from 'react';
import { cx } from './bits';

export function JumpList<T extends string>({ name, sections, box }: { name: string; sections: readonly (readonly [T, string])[]; box: RefObject<HTMLElement | null> }) {
  const [at, setAt] = useState<T>(sections[0][0]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const see = () => {
      const top = el.getBoundingClientRect().top + 48;
      const last = el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 4;
      let cur = sections[0][0];
      for (const [id] of sections) if ((document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) <= top) cur = id;
      setAt(last ? sections[sections.length - 1][0] : cur);
    };
    see();
    el.addEventListener('scroll', see, { passive: true });
    // a section whose content is still loading is a line high; when it arrives the page may not scroll (#879)
    const ro = new ResizeObserver(see);
    for (const [id] of sections) {
      const s = document.getElementById(id);
      if (s) ro.observe(s);
    }
    return () => {
      el.removeEventListener('scroll', see);
      ro.disconnect();
    };
  }, [box, sections]);
  const go = (id: T) => document.getElementById(id)?.scrollIntoView({ block: 'start' });
  return (
    // not a target for a tour: a step that names a section points at the section itself (ui/guideTarget.ts)
    <nav aria-label={name} data-tab-group className="scroll-y shrink-0 border-b border-line bg-panel px-5 py-2 [@container(min-width:1080px)]:w-[212px] [@container(min-width:1080px)]:border-b-0 [@container(min-width:1080px)]:border-r [@container(min-width:1080px)]:px-2.5 [@container(min-width:1080px)]:py-3">
      <select value={at} onChange={(e) => go(e.target.value as T)} aria-label="Go to section" className="h-8 w-full rounded-control border border-line bg-raise px-2 text-[16px] font-medium sm:text-body [@container(min-width:1080px)]:hidden">
        {sections.map(([id, label]) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </select>
      <div className="hidden [@container(min-width:1080px)]:block">
        {sections.map(([id, label]) => (
          <button key={id} type="button" onClick={() => go(id)} aria-current={at === id ? 'location' : undefined} className={cx('block min-h-7 w-full rounded-control px-2.5 py-1 text-left text-body leading-tight', at === id ? 'bg-ink text-bg' : 'hover:bg-hover')}>
            {label}
          </button>
        ))}
      </div>
    </nav>
  );
}
