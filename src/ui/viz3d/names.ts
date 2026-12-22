/** Names on a picture that never cover each other. A box is the space something takes, in the picture's own units. */
export type Box = [left: number, top: number, right: number, bottom: number];
const hits = (b: Box, t: Box) => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1];
/** Where the name w × h of a shape of radius r at (x, y) goes: above it, below, right, then left, slid in from the
 *  frame's edge, clear of every name placed and every shape in `taken` (#1025, #1153). Returns the box, or null when
 *  there is no room; the name is then left off. */
export function placeAround(taken: Box[], x: number, y: number, r: number, w: number, h: number, frame: Box): Box | null {
  const left = Math.max(frame[0], Math.min(frame[2] - w, x - w / 2));
  for (const [l, t] of [[left, y - r - h - 1], [left, y + r + 1], [x + r + 4, y - h / 2], [x - r - 4 - w, y - h / 2], [left, y - r - 2 * h - 1], [left, y + r + h + 1]]) {
    const b: Box = [l, t, l + w, t + h];
    if (b[0] < frame[0] || b[1] < frame[1] || b[2] > frame[2] || b[3] > frame[3] || taken.some((q) => hits(b, q))) continue;
    taken.push(b);
    return b;
  }
  return null;
}
/** Where a name w × h goes beside a dot at (x, y) on a map: right of it, then left, above the dot's middle, then below,
 *  inside the frame and clear of what is placed. Returns the text's left edge and baseline, or null: left off. */
export function placeBeside(taken: Box[], x: number, y: number, w: number, h: number, frame: Box): [left: number, baseline: number] | null {
  for (const [left, top] of [[x + 5, y - h], [x + 5, y + 2], [x - 5 - w, y - h], [x - 5 - w, y + 2]]) {
    const b: Box = [left, top, left + w, top + h];
    if (b[0] < frame[0] || b[1] < frame[1] || b[2] > frame[2] || b[3] > frame[3]) continue;
    if (taken.some((t) => hits(b, t))) continue;
    taken.push(b);
    return [left, top + h - 3];
  }
  return null;
}
