// The picture above a shipment's journey (#1506), in a look that has one. The journey chart under it is the same in every
// look and holds the same facts, so when the scene cannot be drawn the chart is simply all there is.
import type { CalErr } from '@/kernel/conformal';
import type { ExceptionState, ShipmentState } from '@/kernel/types';
import { hasWater, OrElse, sceneFile, useLookName, useScene } from './scenes/load';

export interface JourneySceneProps {
  s: ShipmentState;
  now: number;
  live: boolean;
  exceptions: ExceptionState[];
  errs: CalErr[];
  knownAt: (sid: string) => number;
}
const WATER = sceneFile<JourneySceneProps>(() => import('./scenes/WaterJourney'));
const ENGRAVED = sceneFile<JourneySceneProps>(() => import('./scenes/EngravedJourney'));

export function JourneyScene(p: JourneySceneProps) {
  const look = useLookName();
  const file = hasWater(look) ? WATER : look === 'engraved' ? ENGRAVED : null;
  return file && <Shown key={file === WATER ? 'water' : look} {...p} file={file} />;
}

function Shown({ file, ...p }: JourneySceneProps & { file: typeof WATER }) {
  const Scene = useScene(file, true, false);
  if (Scene === 'none') return null;
  if (Scene === 'waiting') return <div data-testid="journey-space" className="h-[273px] border-b border-line sm:h-[239px]" />;
  return (
    <OrElse instead={null}>
      <Scene {...p} />
    </OrElse>
  );
}
