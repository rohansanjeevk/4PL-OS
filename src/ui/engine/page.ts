// The page's one engine (#1415), wired to the real browser, and what holds its level down from outside: a person who
// asked for less motion, a level set by hand, and a battery that is low and not charging. Battery state is read where the
// browser offers it; elsewhere only measured frame time decides.
import { Engine, type Env } from './engine';
import type { Level } from './levels';

const browser = (): Env => {
  let held = 0;
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) held += e.duration;
    }).observe({ type: 'longtask' });
  } catch {
    /* not reported here: every slow frame then counts against the picture, which only makes it simpler */
  }
  return {
    now: () => performance.now(),
    frame: (f) => requestAnimationFrame(f),
    cancel: (id) => cancelAnimationFrame(id),
    hidden: () => document.visibilityState === 'hidden',
    onHidden: (f) => {
      document.addEventListener('visibilitychange', f);
      return () => document.removeEventListener('visibilitychange', f);
    },
    watch: (el, f) => {
      const io = new IntersectionObserver((es) => f(es[es.length - 1].isIntersecting));
      io.observe(el);
      return () => io.disconnect();
    },
    busy: () => {
      const b = held;
      held = 0;
      return b;
    },
  };
};

interface Battery extends EventTarget {
  level: number;
  charging: boolean;
}
export const LOW_BATTERY = 0.2;

/** `?drawing=2d`, `?drawing=webgl` or `?drawing=still` in the address, or the same kept as `4pl.drawing`. */
function chosen(): Level | null {
  try {
    const q = new URLSearchParams(location.search).get('drawing') ?? localStorage.getItem('4pl.drawing');
    return q === 'still' ? 'still' : q === '2d' ? 'light' : q === 'webgl' ? 'standard' : null;
  } catch {
    return null;
  }
}

let one: Engine | null = null;
export function engine(): Engine {
  if (!one) {
    const e = (one = new Engine(browser()));
    const less = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
    const motion = () => e.hold('motion', less?.matches ? 'still' : null);
    less?.addEventListener('change', motion);
    motion();
    void (navigator as { getBattery?: () => Promise<Battery> }).getBattery?.().then(
      (b) => {
        const look = () => e.hold('battery', !b.charging && b.level <= LOW_BATTERY ? 'light' : null);
        b.addEventListener('levelchange', look);
        b.addEventListener('chargingchange', look);
        look();
      },
      () => undefined,
    );
  }
  one.hold('chosen', chosen()); // read again for each picture, as it can be changed without a reload
  return one;
}
