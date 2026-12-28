// What Engraved Ledger's scenes share (#1506): the ink for each state, and the swell of a line.
import type { Paint } from '../viz/waterLayout';

export const INK: Record<Paint, string> = { past: 'var(--red)', late: 'var(--amber)', risk: 'var(--amber)', ok: 'var(--ink)' };

/** A line's swell: pointed at both ends, the way a graver goes in and comes out. A long one keeps its depth between them, and one
 *  that goes on past the picture is cut off square. */
function swell(w: number, h: number, tip: number, open?: boolean) {
  const m = h / 2;
  const t = Math.min(tip, w / 2);
  const out = open ? `H${w}V${h}` : `H${w - t}C${w - t * 0.52} 0 ${w - t * 0.44} ${m} ${w} ${m}C${w - t * 0.44} ${m} ${w - t * 0.52} ${h} ${w - t} ${h}`;
  return `M0 ${m}C${t * 0.44} ${m} ${t * 0.52} 0 ${t} 0${out}H${t}C${t * 0.52} ${h} ${t * 0.44} ${m} 0 ${m}Z`;
}

/** `at`: where along a long swell the day it is due falls. A notch marks it, so its far end is not taken for the due date. */
export function Swell({ paint, w, h, tip, at, open }: { paint: Paint; w: number; h: number; tip: number; at?: number; open?: boolean }) {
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
