// The picture that opens the Tower (#1506): in Current, the arrivals river as it is. A look that has a scene of its own
// opens on that, with the river one press away, and the choice is kept in this browser.
import { useState } from 'react';
import { ArrivalsRiver, type RiverProps } from './ArrivalsRiver';
import { cx } from './bits';
import { hasWater, OrElse, sceneFile, useLookName, useScene } from './scenes/load';

const WATER = sceneFile<RiverProps>(() => import('./scenes/WaterTower'));
const ENGRAVED = sceneFile<RiverProps>(() => import('./scenes/EngravedTower'));

const KEY = 'fourpl.tower';
type Show = 'scene' | 'chart';
const saved = (): Show => {
  try {
    return localStorage.getItem(KEY) === 'chart' ? 'chart' : 'scene';
  } catch {
    return 'scene';
  }
};

export function TowerPicture(p: RiverProps) {
  const look = useLookName();
  const file = hasWater(look) ? WATER : look === 'engraved' ? ENGRAVED : null;
  if (!file) return <ArrivalsRiver {...p} />;
  return <WithScene key={look === 'engraved' ? look : 'water'} {...p} file={file} />;
}

function WithScene({ file, ...p }: RiverProps & { file: typeof WATER }) {
  const [show, setShow] = useState<Show>(saved);
  const Scene = useScene(file, show === 'scene');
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
  if (show === 'chart' || Scene === 'none') return chart;
  if (Scene === 'waiting') return <div className="min-h-[560px] border-b border-line" />;
  return (
    <OrElse instead={chart}>
      <Scene {...p} tools={tools} />
    </OrElse>
  );
}
