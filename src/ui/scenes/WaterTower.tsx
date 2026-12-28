// The Waterline's Tower (#1506): a shipment with an open exception floats, the rest are under the surface. A flat drawing of the
// layout in viz/waterLayout.ts, in the page's own colours. It moves only when a shipment does: one whose exception opens comes up.
import type { RiverProps } from '../ArrivalsRiver';
import { layoutWater, type WaterLayout } from '../viz/waterLayout';
import { TowerFrame, type TowerDraw } from './TowerFrame';
import { Hull, WaterDefs } from './waterparts';

const WATER: TowerDraw<WaterLayout & { split: number }> = {
  label: 'Shipments on the waterline',
  testId: 'water-tower',
  className: 'water-scene',
  sky: 'water-sky',
  layout: (items, needs, { x0, x1, narrow }) => {
    const L = layoutWater(items, needs, { x0, x1, air: 150, least: narrow ? 56 : 44, water: narrow ? 160 : 240, doors: narrow });
    return { ...L, split: L.waterY };
  },
  shown: { up: 'float', down: 'are under the water' },
  caption: (each) => `${each === 1 ? 'One box is one shipment' : `One box is ${each.toLocaleString('en-IN')} shipments`}, over the day it is due. It floats while an exception on it is open.`,
  words: 'var(--scene-words)',
  Back: ({ L, w }) => (
    <>
      <WaterDefs id="wt" />
      {/* the sea behind the cut, to the horizon */}
      <rect x={0} width={w} y={L.waterY - 15} height={16} fill="url(#wt-far)" pointerEvents="none" />
    </>
  ),
  Between: ({ L, w, chosen }) => (
    <g pointerEvents="none">
      <rect x={0} width={w} y={L.waterY} height={L.height - L.waterY} fill="url(#wt-sea)" opacity=".9" />
      {chosen && <rect x={chosen[0]} width={chosen[1] - chosen[0]} y={L.waterY} height={L.height - L.waterY} fill="#fff" opacity=".12" />}
      <path d={`M0 ${L.waterY}H${w}`} stroke="var(--scene-line)" strokeWidth="1.5" />
    </g>
  ),
  Mark: ({ c, narrow }) => (
    <>
      <Hull paint={c.paint} w={c.w} h={c.h} doors={narrow && c.up} />
      {c.up && c.items.length === 1 && c.w > 54 && (
        <text x="6" y={c.h / 2 + 3} fontSize="11" fontWeight="600" fill={c.paint === 'risk' ? 'var(--scene-letter)' : 'var(--bg)'} className="tnum">
          {c.items[0].ref.split('-').pop()}
        </text>
      )}
    </>
  ),
  Swatch: ({ paint, narrow }) => (
    <svg width={narrow ? 12 : 20} height={narrow ? 11 : 7} aria-hidden="true">
      <Hull paint={paint} w={narrow ? 12 : 20} h={narrow ? 11 : 7} doors={narrow} />
    </svg>
  ),
  ring: (c) => (c.up ? 'var(--ink)' : '#fff'),
};

export default function WaterTower(p: RiverProps) {
  return <TowerFrame {...p} draw={WATER} />;
}
