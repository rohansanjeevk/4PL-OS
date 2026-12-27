// The shapes a mark takes beside its colour (#1537), so red and amber can be told apart without seeing the colours. Red that asks
// for work is a triangle; what is merely to be watched stays a circle; critical is a diamond. One place, so a chart drawn as SVG,
// on a canvas or on the GPU, and its legend, show the same.
export type MarkShape = 'circle' | 'triangle' | 'diamond';

/** The corners of a shape that looks as large as a circle of radius `r`, about its own middle; null for a circle. */
export function markCorners(shape: MarkShape, r: number): [number, number][] | null {
  if (shape === 'circle') return null;
  const R = r * 1.42;
  if (shape === 'diamond') return [[0, -R], [R, 0], [0, R], [-R, 0]];
  const w = R * Math.sin(Math.PI / 3);
  return [[0, -R], [w, R / 2], [-w, R / 2]];
}
/** The same as an SVG path. */
export const markPath = (shape: MarkShape, r: number) => (markCorners(shape, r) ?? []).map(([x, y], i) => `${i ? 'L' : 'M'}${+x.toFixed(2)} ${+y.toFixed(2)}`).join('') + 'Z';
/** Begin the shape on a canvas at a point, ready to fill or stroke. */
export function traceMark(g: CanvasRenderingContext2D, shape: MarkShape, x: number, y: number, r: number) {
  g.beginPath();
  const c = markCorners(shape, r);
  if (!c) return g.arc(x, y, r, 0, Math.PI * 2);
  c.forEach(([dx, dy], i) => (i ? g.lineTo(x + dx, y + dy) : g.moveTo(x + dx, y + dy)));
  g.closePath();
}
/** The triangle as a picture for the GPU, white on clear so it can be given any colour, and how to read it: its middle is the
 *  mark's middle. Drawn at `size`, its corners are `size / 2` from the middle. */
export function triangleIcon() {
  const px = 128;
  const c = document.createElement('canvas');
  c.width = c.height = px;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  traceMark(g, 'triangle', px / 2, px / 2, (px / 2 - 2) / 1.42);
  g.fill();
  return { atlas: c, mapping: { triangle: { x: 0, y: 0, width: px, height: px, anchorX: px / 2, anchorY: px / 2, mask: true } } };
}
