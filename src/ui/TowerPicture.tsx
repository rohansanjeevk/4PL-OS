// The picture that opens the Tower (#1506): in Current, the arrivals river as it is. A look that has a scene of its own
// opens on that, with the river one press away, and the choice is kept in this browser.
import { lazy, Suspense, useState, useSyncExternalStore } from 'react';
import { ArrivalsRiver, type RiverProps } from './ArrivalsRiver';
import { cx } from './bits';

const WaterTower = lazy(() => import('./scenes/WaterTower'));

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
  if (look !== 'waterline' && look !== 'mix') return <ArrivalsRiver {...p} />;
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
  return show === 'chart' ? chart : <Suspense fallback={<div className="min-h-[560px] border-b border-line" />}><WaterTower {...p} tools={tools} /></Suspense>;
}
