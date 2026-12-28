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

export function JourneyScene(p: JourneySceneProps) {
  const has = hasWater(useLookName());
  const Scene = useScene(WATER, has, false);
  if (!has || Scene === 'none') return null;
  if (Scene === 'waiting') return <div data-testid="water-journey-space" className="h-[273px] border-b border-line sm:h-[239px]" />;
  return (
    <OrElse instead={null}>
      <Scene {...p} />
    </OrElse>
  );
}
