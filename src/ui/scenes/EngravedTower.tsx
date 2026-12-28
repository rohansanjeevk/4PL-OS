// Engraved Ledger's Tower (#1506): one engraved line for each open shipment, swelling on the day it is due. Those with an open
// exception are cut deep, the rest are hairlines, so the ink itself says where to look. Drawn from viz/engravedLayout.ts.
import type { RiverProps } from '../ArrivalsRiver';
import { day } from '../format';
import { layoutEngraved, type EngravedLayout } from '../viz/engravedLayout';
import { Swell } from './engravedparts';
import { TowerFrame, type TowerDraw } from './TowerFrame';

const ENGRAVED: TowerDraw<EngravedLayout> = {
  label: 'Shipments as engraved lines',
  testId: 'engraved-tower',
  className: 'engraved-scene',
  sky: '',
  layout: (items, needs, { x0, x1, narrow, days }) => layoutEngraved(items, needs, { x0, x1, days, upper: narrow ? 205 : 215, lower: narrow ? 170 : 280 }),
  shown: { up: 'are cut deep', down: 'are fine lines' },
  caption: (each) => `${each === 1 ? 'One line is one shipment' : `One line is ${each.toLocaleString('en-IN')} shipments`}, up to the day it is due, where it swells. It is cut deep while an exception on it is open.`,
  words: 'var(--muted)',
  Back: () => null,
  Between: ({ L, w }) => (L.up ? <path d={`M20 ${L.split}H${w - 20}`} stroke="var(--ink)" strokeWidth=".7" pointerEvents="none" /> : null),
  Mark: ({ c, narrow, L }) => (
    <>
      <rect x={-2} y={c.h / 2 - Math.max(c.h, 4) / 2} width={c.w + 4} height={Math.max(c.h, 4)} fill="transparent" />
      {/* the way to it: the same hairline for all, since how far off a day is says nothing about trouble */}
      {L.led.has(c.key) && <path d={`M${20 - c.x} ${c.h / 2}H2`} stroke="var(--ink)" strokeWidth=".5" opacity=".42" pointerEvents="none" />}
      <Swell paint={c.paint} w={c.w} h={c.h} tip={c.at == null ? (c.h > 2.2 ? c.w / 2 : c.w / 4) : narrow ? 7 : 36} at={c.at == null ? undefined : c.at - c.x} open={c.open} />
    </>
  ),
  Swatch: ({ paint }) => (
    <svg width="26" height="9" aria-hidden="true"><Swell paint={paint} w={26} h={9} tip={13} /></svg>
  ),
  ring: () => 'var(--ink)',
  extra: {
    key: (L) =>
      L.crates.some((c) => c.at != null) && (
        <span className="flex items-center gap-1.5">
          <svg width="44" height="9" aria-hidden="true" className="shrink-0"><Swell paint="late" w={44} h={9} tip={11} at={11} /></svg>
          A long one is late: from the day it is due, at the notch, to the day it is expected{L.crates.some((c) => c.open) ? '. Cut off, it is expected after the days shown' : ''}
        </span>
      ),
    say: (c) => (c.at == null ? '' : `. Expected ${day(c.items[0].expected)}${c.open ? ', after the days shown' : ''}`),
  },
};

export default function EngravedTower(p: RiverProps) {
  return <TowerFrame {...p} draw={ENGRAVED} />;
}
