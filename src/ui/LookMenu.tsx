import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cx, Spin } from './bits';
import { currentLook, currentScheme, LOOKS, onLook, setLook, setScheme, type Look, type Scheme } from './look';

/** Each look in small: the rail, a heading, a late mark and rows, drawn in that look's own colours. */
const PICTURE: Record<Look, { light: ReactNode; dark: ReactNode }> = (() => {
  const page = (bg: string, rail: string, ink: string, late: string, extra?: ReactNode, r = 1) => (
    <>
      <path fill={bg} d="M0 0h64v44H0z" />
      <path fill={rail} d="M0 0h9v44H0z" />
      {extra}
      <rect x="14" y="7" width="26" height="4.5" rx={r} fill={ink} />
      {[20, 27, 34].map((y, i) => (
        <g key={y}>
          <rect x="14" y={y} width={[20, 27, 17][i]} height="2" fill={ink} opacity=".55" />
          <rect x="50" y={y - 1} width="9" height="4" rx={r} fill={i ? ink : late} opacity={i ? 0.25 : 1} />
        </g>
      ))}
    </>
  );
  const sea = (top: string, water: string) => (
    <>
      <path fill={top} d="M9 0h55v16H9z" />
      <path fill={water} d="M9 16c5-2 9-2 14 0s9 2 14 0 9-2 14 0 9 2 13 0v28H9z" opacity=".32" />
    </>
  );
  const lines = (ink: string) => <path fill="none" stroke={ink} strokeWidth=".6" opacity=".6" d="M9 15h55M9 16.500h55M1 0c7 7 7 15 0 22s7 15 0 22M8 0c-7 7-7 15 0 22s-7 15 0 22" />;
  const cast = (door: string) => (
    <>
      <path fill="#000" opacity=".3" d="M50 19h9l5 4v5h-9z" />
      <path fill={door} d="M0 6h9v8H0z" />
    </>
  );
  return {
    current: { light: page('#f5f4f1', '#16181b', '#17191c', '#bf2f1c'), dark: page('#0f1012', '#16181b', '#e9e7e2', '#f06a55') },
    waterline: { light: page('#eaf1f1', '#0a3d46', '#08242a', '#ad2d15', sea('#d3e1e6', '#1b7f97'), 2), dark: page('#08151b', '#14666c', '#e8f2f2', '#ff8a70', sea('#16303b', '#2f9fb8'), 2) },
    engraved: { light: page('#e4eae8', '#0f3a31', '#0c2a24', '#96143f', lines('#5d8c7b'), 0), dark: page('#14191b', '#0f3a31', '#e8f0ec', '#ff94ab', lines('#9fc9b9'), 0) },
    shadow: { light: page('#dadedf', '#17407f', '#101316', '#c42a12', cast('#f2f1ea'), 0), dark: page('#13171d', '#17407f', '#f4f2ec', '#ff6f50', cast('#f2f1ea'), 0) },
    mix: { light: page('#eaf1f1', '#0a3d46', '#08242a', '#96143f', <>{sea('#d3e1e6', '#1b7f97')}<path fill="#e4eae8" d="M37 16h27v28H37z" /><path fill="none" stroke="#0c2a24" strokeWidth=".6" opacity=".5" d="M37 16v28M37 24h27M37 31h27M37 38h27" /></>, 1), dark: page('#08151b', '#14666c', '#e8f2f2', '#ff94ab', <>{sea('#16303b', '#2f9fb8')}<path fill="#14191b" d="M37 16h27v28H37z" /><path fill="none" stroke="#e8f0ec" strokeWidth=".6" opacity=".5" d="M37 16v28M37 24h27M37 31h27M37 38h27" /></>, 1) },
  };
})();

const SCHEMES: [Scheme, string][] = [['auto', 'As my device'], ['light', 'Light'], ['dark', 'Dark']];

export default function LookMenu({ onClose }: { onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const [, redraw] = useState(0);
  const [busy, setBusy] = useState<Look | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => onLook(() => redraw((n) => n + 1)), []);
  useEffect(() => {
    const root = box.current!;
    const opener = root.parentElement!.querySelector('button')!;
    root.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    const off = (e: MouseEvent) => !root.parentElement!.contains(e.target as Node) && close.current();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        opener.focus();
        return close.current();
      }
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const all = [...root.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
      all[(all.indexOf(document.activeElement as HTMLElement) + step + all.length) % all.length].focus();
    };
    document.addEventListener('mousedown', off);
    root.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', off);
      root.removeEventListener('keydown', key);
    };
  }, []);
  // a bar on several rows can leave the button at its left end: the menu then opens to the right of it, not under the rail
  useLayoutEffect(() => {
    const el = box.current!;
    if (getComputedStyle(el).position !== 'absolute') return; // a phone: across the page
    // by its place in the layout: it is still growing into view now, and measures small
    const left = el.parentElement!.getBoundingClientRect().left + el.offsetLeft;
    const over = (el.closest('header')?.getBoundingClientRect().left ?? 0) + 8 - left;
    if (over > 0) el.style.right = `${-over}px`;
  }, []);
  const look = currentLook();
  const scheme = currentScheme();
  // the pictures follow the page: which half of light-dark() it shows now
  const dark = scheme === 'dark' || (scheme === 'auto' && (document.documentElement.dataset.theme ? document.documentElement.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches));
  const pick = async (id: Look) => {
    setFailed(null);
    setBusy(id);
    try {
      await setLook(id);
    } catch {
      setFailed('That look did not load. Check the connection and choose it again.');
    }
    setBusy(null);
  };
  return (
    <div ref={box} role="menu" aria-label="Look" className="scroll-y absolute right-0 top-8 z-50 max-h-[calc(100dvh-60px)] w-[320px] whitespace-normal rounded-card border border-line bg-raise py-1 shadow-float max-sm:fixed max-sm:inset-x-2 max-sm:top-24 max-sm:max-h-[70dvh] max-sm:w-auto">
      {LOOKS.map((l) => (
        <button key={l.id} type="button" role="menuitemradio" aria-label={l.name} aria-describedby={`look-${l.id}`} aria-checked={look === l.id} onClick={() => void pick(l.id)} className={cx('flex w-full items-center gap-3 px-3 py-1.5 text-left hover:bg-hover', look === l.id && 'bg-sel')}>
          <svg width="64" height="44" viewBox="0 0 64 44" aria-hidden="true" className="shrink-0 outline outline-1 outline-line">
            {PICTURE[l.id][dark ? 'dark' : 'light']}
          </svg>
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 text-body font-medium">
              {l.name}
              {busy === l.id && <Spin />}
            </span>
            <span id={`look-${l.id}`} className="block text-small text-muted">{l.about}</span>
          </span>
        </button>
      ))}
      {failed && <p role="alert" className="px-3 py-1.5 text-small text-red">{failed}</p>}
      <div role="group" aria-label="Light or dark" className="mt-1 flex gap-1 border-t border-line2 px-2 pb-1 pt-2">
        {SCHEMES.map(([id, label]) => (
          <button key={id} type="button" role="menuitemradio" aria-checked={scheme === id} onClick={() => setScheme(id)} className={cx('h-7 flex-1 rounded-control text-small font-medium', scheme === id ? 'bg-sel' : 'text-muted hover:bg-hover')}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
