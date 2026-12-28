// Engraved Ledger's Tower (#1506): one engraved line for each open shipment, swelling on the day it is due. Those with an open
// exception are cut deep, the rest are hairlines, so the ink itself says where to look. Drawn from viz/engravedLayout.ts.
import type { RiverProps } from '../ArrivalsRiver';
import { day } from '../format';
import { layoutEngraved, type EngravedLayout } from '../viz/engravedLayout';
import type { Paint } from '../viz/waterLayout';
import { TowerFrame, type TowerDraw } from './TowerFrame';

const INK: Record<Paint, string> = { past: 'var(--red)', late: 'var(--amber)', risk: 'var(--amber)', ok: 'var(--ink)' };

/** A line's swell: pointed at both ends, the way a graver goes in and comes out. A long one keeps its depth between them, and one
 *  that goes on past the picture is cut off square. */
function swell(w: number, h: number, tip: number, open?: boolean) {
  const m = h / 2;
  const t = Math.min(tip, w / 2);
  const out = open ? `H${w}V${h}` : `H${w - t}C${w - t * 0.52} 0 ${w - t * 0.44} ${m} ${w} ${m}C${w - t * 0.44} ${m} ${w - t * 0.52} ${h} ${w - t} ${h}`;
  return `M0 ${m}C${t * 0.44} ${m} ${t * 0.52} 0 ${t} 0${out}H${t}C${t * 0.52} ${h} ${t * 0.44} ${m} 0 ${m}Z`;
}

/** `at`: where along a long swell the day it is due falls. A notch marks it, so its far end is not taken for the due date. */
function Swell({ paint, w, h, tip, at, open }: { paint: Paint; w: number; h: number; tip: number; at?: number; open?: boolean }) {
  // at risk is light inside, and pale where a line is too fine for that, so the four are told apart without their colour
  const risk = paint === 'risk';
  return (
    <>
      {open && <path d={`M${w - 4} 0V${h}M${w - 9} 0V${h}`} stroke={INK[paint]} strokeWidth="2.4" />}
      <path d={swell(open ? w - 13 : w, h, tip, open)} fill={risk && h > 4 ? 'var(--amberbg)' : INK[paint]} opacity={risk && h <= 4 ? 0.5 : 1} stroke={risk && h > 4 ? INK[paint] : 'none'} strokeWidth="1.3" />
      {at != null && <path d={`M${at} -1V${h + 1}`} stroke="var(--bg)" strokeWidth="2.6" />}
    </>
  );
}

const ENGRAVED: TowerDraw<EngravedLayout> = {
  label: 'Shipments as engraved lines',
  testId: 'engraved-tower',
  className: 'engraved-scene',
  sky: '',
  layout: (items, needs, { x0, x1, narrow, days }) => layoutEngraved(items, needs, { x0, x1, days, upper: narrow ? 180 : 215, lower: narrow ? 170 : 280 }),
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
