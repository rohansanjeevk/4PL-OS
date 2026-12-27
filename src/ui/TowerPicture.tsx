// The picture that opens the Tower (#1506): in Current, the arrivals river as it is. A look that has a scene of its own
// opens on that, with the river one press away, and the choice is kept in this browser.
import { Component, useEffect, useState, useSyncExternalStore, type ComponentType, type ReactNode } from 'react';
import { reportError } from '@/kernel/errorreport';
import { ArrivalsRiver, type RiverProps } from './ArrivalsRiver';
import { cx } from './bits';

/** A scene that stops with an error gives way to the chart, not to a message where the Tower should be. */
class OrChart extends Component<{ chart: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.warn('The scene stopped, so the Tower shows the chart:', error);
    reportError('render', error);
  }
  render() {
    return this.state.failed ? this.props.chart : this.props.children;
  }
}

type Scene = ComponentType<RiverProps>;
let ready: Scene | null = null; // kept between visits to the Tower
const SLOW = 2000;
/** The scene's file, or what to show instead of it: nothing for two seconds, then the chart until it comes. */
function useScene(wanted: boolean): Scene | 'waiting' | 'chart' {
  const [at, setAt] = useState<Scene | 'waiting' | 'chart'>(() => ready ?? 'waiting');
  useEffect(() => {
    if (!wanted || ready) return;
    let on = true;
    const late = setTimeout(() => on && setAt('chart'), SLOW);
    import('./scenes/WaterTower').then(
      (m) => {
        ready = m.default;
        clearTimeout(late);
        if (on) setAt(() => m.default);
      },
      (e) => {
        clearTimeout(late);
        console.warn('The scene did not load, so the Tower shows the chart:', e);
        if (on) setAt('chart');
      },
    );
    return () => {
      on = false;
      clearTimeout(late);
    };
  }, [wanted]);
  return at;
}

const KEY = 'fourpl.tower';
type Show = 'scene' | 'chart';
const saved = (): Show => {
  try {
    return localStorage.getItem(KEY) === 'chart' ? 'chart' : 'scene';
  } catch {
    return 'scene';
  }
};

// read from the page, not from look.ts: somebody on Current never loads that file
const follow = (f: () => void) => {
  const o = new MutationObserver(f);
  o.observe(document.documentElement, { attributes: true, attributeFilter: ['data-look'] });
  return () => o.disconnect();
};
const useLookName = () => useSyncExternalStore(follow, () => document.documentElement.dataset.look ?? 'current');

export function TowerPicture(p: RiverProps) {
  const look = useLookName();
  const [show, setShow] = useState<Show>(saved);
  const has = look === 'waterline' || look === 'mix';
  const Scene = useScene(has && show === 'scene');
  if (!has) return <ArrivalsRiver {...p} />;
  const pick = (s: Show) => {
    setShow(s);
    try {
      localStorage.setItem(KEY, s);
    } catch {
      /* storage switched off: kept until the page is closed */
    }
  };
  const tools = (
    <div role="group" aria-label="Picture" className="flex h-7 items-center overflow-hidden rounded-control border border-line bg-raise text-small">
      {([['scene', 'Scene'], ['chart', 'Chart']] as const).map(([s, name]) => (
        <button key={s} type="button" aria-pressed={show === s} onClick={() => pick(s)} className={cx('h-full px-2.5', show === s ? 'bg-sel font-medium' : 'text-muted hover:bg-hover')}>
          {name}
        </button>
      ))}
    </div>
  );
  const chart = <ArrivalsRiver {...p} tools={tools} />;
  if (show === 'chart' || Scene === 'chart') return chart;
  if (Scene === 'waiting') return <div className="min-h-[560px] border-b border-line" />;
  return (
    <OrChart chart={chart}>
      <Scene {...p} tools={tools} />
    </OrChart>
  );
}
