// Engraved Ledger's Tower (#1506): one engraved line for each open shipment, swelling on the day it is due. Those with an open
// exception are cut deep, the rest are hairlines, so the ink itself says where to look. Drawn from viz/engravedLayout.ts.
import type { RiverProps } from '../ArrivalsRiver';
import { layoutEngraved, type EngravedLayout } from '../viz/engravedLayout';
import type { Paint } from '../viz/waterLayout';
import { TowerFrame, type TowerDraw } from './TowerFrame';

const INK: Record<Paint, string> = { past: 'var(--red)', late: 'var(--amber)', risk: 'var(--amber)', ok: 'var(--ink)' };

/** A line's swell: pointed at both ends, the way a graver goes in and comes out. */
const swell = (w: number, h: number) => `M0 ${h / 2}C${w * 0.22} ${h / 2} ${w * 0.26} 0 ${w * 0.5} 0S${w * 0.78} ${h / 2} ${w} ${h / 2}C${w * 0.78} ${h / 2} ${w * 0.74} ${h} ${w * 0.5} ${h}S${w * 0.22} ${h / 2} 0 ${h / 2}Z`;

function Swell({ paint, w, h }: { paint: Paint; w: number; h: number }) {
  // at risk is an outline, so the four are told apart without their colour
  return paint === 'risk' && h > 4 ? <path d={swell(w, h)} fill="var(--panel)" stroke={INK[paint]} strokeWidth="1.3" /> : <path d={swell(w, h)} fill={INK[paint]} />;
}

const ENGRAVED: TowerDraw<EngravedLayout> = {
  label: 'Shipments as engraved lines',
  testId: 'engraved-tower',
  className: 'engraved-scene',
  sky: '',
  layout: (items, needs, { x0, x1, narrow }) => layoutEngraved(items, needs, { x0, x1, upper: narrow ? 180 : 210, lower: narrow ? 170 : 230 }),
  shown: { up: 'are cut deep', down: 'are fine lines' },
  caption: (each) => `${each === 1 ? 'One line is one shipment' : `One line is ${each.toLocaleString('en-IN')} shipments`}, up to the day it is due, where it swells. It is cut deep while an exception on it is open.`,
  words: 'var(--muted)',
  Back: () => null,
  Between: ({ L, w }) => (L.up ? <path d={`M20 ${L.split}H${w - 20}`} stroke="var(--ink)" strokeWidth=".7" pointerEvents="none" /> : null),
  Mark: ({ c }) => (
    <>
      <rect x={-2} y={c.h / 2 - Math.max(c.h, 4) / 2} width={c.w + 4} height={Math.max(c.h, 4)} fill="transparent" />
      <path d={`M${20 - c.x} ${c.h / 2}H4`} stroke={INK[c.paint]} strokeWidth={c.up ? 1.3 : 0.55} opacity={c.up ? 0.9 : 0.6} pointerEvents="none" />
      <Swell paint={c.paint} w={c.w} h={c.h} />
    </>
  ),
  Swatch: ({ paint }) => (
    <svg width="26" height="9" aria-hidden="true"><Swell paint={paint} w={26} h={9} /></svg>
  ),
  ring: () => 'var(--ink)',
};

export default function EngravedTower(p: RiverProps) {
  return <TowerFrame {...p} draw={ENGRAVED} />;
}
