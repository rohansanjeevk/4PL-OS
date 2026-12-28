// The Waterline's invoice (#1506), where everything goes, with no drawing in it. A hull with amounts painted up its side: the
// agreed price is its load line, the billed price is where the water stands. The scale is a close-up round the two, so a
// small difference can be seen, and the picture says so.
import type { InvoiceLevels } from '@/kernel/moneyflow';

export interface HullLayout {
  y: (cents: number) => number;
  water: number;
  load: number | null;
  marks: { cents: number; y: number }[];
}

/** A round amount at or above `v`: 1, 2 or 5 times a power of ten. */
export function roundStep(v: number): number {
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 5, 10].find((n) => n * p >= v - 1e-9) ?? 10) * p;
}

export function layoutHull(l: Pick<InvoiceLevels, 'billed' | 'agreed'>, h: number): HullLayout {
  const lo0 = Math.min(l.billed, l.agreed ?? l.billed);
  const hi0 = Math.max(l.billed, l.agreed ?? l.billed);
  // the difference takes a little under half the height; when there is hardly any, the picture is a tenth of the price
  const span = Math.max((hi0 - lo0) * 2.3, hi0 * 0.1, 1000);
  const mid = (lo0 + hi0) / 2 + span * 0.04;
  const y = (c: number) => h / 2 - ((c - mid) / span) * h;
  const step = roundStep(Math.max(100, span / 8));
  const marks: HullLayout['marks'] = [];
  for (let c = Math.ceil(Math.max(0, mid - span / 2) / step) * step; c <= mid + span / 2; c += step) if (y(c) > 10 && y(c) < h - 8) marks.push({ cents: c, y: y(c) });
  return { y, water: y(l.billed), load: l.agreed == null ? null : y(l.agreed), marks };
}
