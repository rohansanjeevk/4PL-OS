// The frame every uncertainty and risk visual sits in (#834): a 3D view where the browser can draw one (three.js,
// loaded only when the visual opens), the flat SVG version with the same facts otherwise or on request, and a line
// saying which is shown. The table or summary that carries the same facts for keyboard and screen readers is the
// caller's, outside this frame.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cx } from '../bits';

export function useReducedMotion(): boolean {
  const q = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const [r, setR] = useState(!!q?.matches);
  useEffect(() => {
    if (!q) return;
    const f = () => setR(q.matches);
    q.addEventListener?.('change', f);
    return () => q.removeEventListener?.('change', f);
  }, [q]);
  return r;
}

/** A design token resolved to a colour three.js can read (`#rrggbb`), in the current theme. */
export function tokenColor(name: string, fallback = '#888888'): string {
  if (typeof document === 'undefined') return fallback;
  const p = document.createElement('span');
  p.style.color = `var(${name})`;
  p.style.display = 'none';
  document.body.appendChild(p);
  const c = getComputedStyle(p).color;
  p.remove();
  const m = /rgba?\((\d+)[, ]+(\d+)[, ]+(\d+)/.exec(c);
  if (!m) return fallback;
  return `#${[m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, '0')).join('')}`;
}

export interface Scene3D<D> {
  kind: 'WebGPU' | 'WebGL';
  update(data: D): void;
  dispose(): void;
}
export type Mount3D<D> = (el: HTMLElement, data: D, o: { reduced: boolean; onHover: (h: Hover | null) => void; onPick?: (id: string) => void }) => Promise<Scene3D<D>>;
export interface Hover {
  x: number;
  y: number;
  text: string;
}

type Mode = 'loading' | '3d' | 'flat' | 'unavailable';

/**
 * `load` imports the scene module (a dynamic import, so three.js arrives only with the visual). Until it has drawn,
 * and whenever it cannot, `flat` is shown.
 */
export function VizFrame<D>({ label, testId, load, data, flat, height = 320, onPick }: { label: string; testId: string; load: () => Promise<Mount3D<D>>; data: D; flat: ReactNode; height?: number; onPick?: (id: string) => void }) {
  const reduced = useReducedMotion();
  const [want3d, setWant3d] = useState(true);
  const [mode, setMode] = useState<Mode>('loading');
  const [kind, setKind] = useState<string>('');
  const [hover, setHover] = useState<Hover | null>(null);
  const el = useRef<HTMLDivElement>(null);
  const sc = useRef<Scene3D<D> | null>(null);
  const latest = useRef(data);
  latest.current = data;
  const pick = useRef(onPick);
  pick.current = onPick;

  useEffect(() => {
    if (!want3d) {
      setMode((m) => (m === 'unavailable' ? m : 'flat'));
      return;
    }
    let off = false;
    setMode('loading');
    (async () => {
      try {
        const mount = await load();
        if (off || !el.current) return;
        const s = await mount(el.current, latest.current, { reduced, onHover: setHover, onPick: (id) => pick.current?.(id) });
        if (off) return s.dispose();
        sc.current = s;
        setKind(s.kind);
        setMode('3d');
      } catch {
        if (!off) setMode('unavailable');
      }
    })();
    return () => {
      off = true;
      sc.current?.dispose();
      sc.current = null;
      setHover(null);
    };
    // the scene is rebuilt only when 3D is switched or motion preference changes; data goes through update()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [want3d, reduced]);
  useEffect(() => {
    sc.current?.update(data);
  }, [data]);

  const show3d = want3d && (mode === '3d' || mode === 'loading');
  return (
    <div data-testid={testId} data-mode={mode === '3d' ? `3d-${kind.toLowerCase()}` : mode} className="relative">
      <div className="mb-1 flex flex-wrap items-center gap-2 text-[11.5px] text-muted">
        <span data-testid={`${testId}-drawn`}>
          {mode === '3d' ? `3D, drawn with ${kind}` : mode === 'loading' ? 'Loading the 3D view…' : mode === 'unavailable' ? 'Flat view: this browser cannot draw 3D here' : 'Flat view'}
          {reduced && mode === '3d' ? ' · reduced motion: a still frame' : ''}
          {mode === '3d' ? ' · drag to turn, Ctrl + wheel to zoom' : ''}
        </span>
        {mode !== 'unavailable' && (
          <span className="ml-auto inline-flex overflow-hidden rounded-[4px] border border-line" role="group" aria-label={`${label}: view`}>
            {(
              [
                [true, '3D'],
                [false, 'Flat'],
              ] as const
            ).map(([v, l]) => (
              <button key={l} type="button" aria-pressed={want3d === v} onClick={() => setWant3d(v)} className={cx('h-[22px] px-2 text-[11.5px]', want3d === v ? 'bg-ink text-bg' : 'bg-raise hover:bg-hover')}>
                {l}
              </button>
            ))}
          </span>
        )}
      </div>
      {show3d && (
        <div className="relative overflow-hidden rounded-[4px] border border-line bg-panel" style={{ height }} aria-hidden="true">
          <div ref={el} className="absolute inset-0" />
          {hover && (
            <div className="pointer-events-none absolute z-10 max-w-[280px] whitespace-pre-line rounded-[4px] border border-line bg-raise px-2 py-1 text-[11.5px] text-ink shadow" style={{ left: Math.min(hover.x + 12, 9999), top: hover.y + 12 }}>
              {hover.text}
            </div>
          )}
        </div>
      )}
      {!show3d && flat}
    </div>
  );
}
