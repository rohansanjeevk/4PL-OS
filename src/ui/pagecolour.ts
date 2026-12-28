// Colours for what is drawn off the page: maps, 3D scenes and canvases cannot read CSS variables, so they are given colours worked
// out from the page's tokens. This is the one place that does it, and that says when to do it again: when the look, or light and
// dark, changes while the drawing is open (#1161, #1585).
import { useEffect, useMemo, useState } from 'react';

/** A design token as the browser resolves it now, as rgb(). */
export function cssColour(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback;
  const probe = document.createElement('span');
  probe.style.color = `var(${name})`;
  probe.style.display = 'none';
  document.body.appendChild(probe);
  const c = getComputedStyle(probe).color;
  probe.remove();
  return c || fallback;
}

/** The same as `#rrggbb`, which three.js reads. */
export function tokenColor(name: string, fallback = '#888888'): string {
  const m = /rgba?\((\d+)[, ]+(\d+)[, ]+(\d+)/.exec(cssColour(name, fallback));
  if (!m) return fallback;
  return `#${[m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, '0')).join('')}`;
}

/** The look and the page's background: two looks may share a background, and light and dark share a look. */
const now = () => `${(typeof document !== 'undefined' && document.documentElement.dataset.look) || 'current'} ${cssColour('--bg', '#f2f1ec')}`;

/**
 * Changes whenever the colours on the page may have, and only then: the app's own look and light or dark switches, and the
 * device's. Whatever draws from colours it worked out lists this as a dependency.
 */
export function usePageLook(): string {
  const [look, setLook] = useState(now);
  useEffect(() => {
    const read = () => setLook(now());
    read();
    const seen = new MutationObserver(read);
    seen.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-look', 'class', 'style'] });
    const device = matchMedia('(prefers-color-scheme: dark)');
    device.addEventListener('change', read);
    return () => {
      seen.disconnect();
      device.removeEventListener('change', read);
    };
  }, []);
  return look;
}

/** Colours for a 3D scene, kept current while it is open: `read` is called again when the look, or light and dark, changes.
 *  The result is a new object only then, so a scene can compare it to know that it must repaint. */
export function useTokenColors<T>(read: () => T): T {
  const look = usePageLook();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(read, [look]);
}
