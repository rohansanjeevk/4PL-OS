/** Where a name w × h centred on (x, y) can go without covering one already placed: as it is, then nudged down or up.
 *  Returns the y it was placed at, or null when there is no room; the name is then left off (#1025). */
export type Box = [left: number, top: number, right: number, bottom: number];
export function placeName(taken: Box[], x: number, y: number, w: number, h: number): number | null {
  for (const dy of [0, 1, -1, 2, -2]) {
    const top = y + dy * h - h / 2;
    const b: Box = [x - w / 2, top, x + w / 2, top + h];
    if (taken.some((t) => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1])) continue;
    taken.push(b);
    return y + dy * h;
  }
  return null;
}
