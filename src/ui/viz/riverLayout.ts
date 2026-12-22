// The geometry of the arrivals river (#1074), with no drawing in it. Each mode is a stream as thick as the shipments still
// to come. A shipment is one strand; the strands lie in order of due date, the next one due at the lower edge, so each
// leaves from the edge on its due date and the stream closes up behind it. A late or at-risk one drops out of the
// stream to a row of its own below; a late one runs on to its expected arrival.
import { PAST, RIVER_DAYS, RIVER_MODES, type RiverItem } from '@/kernel/arrivalsriver';
import type { Mode } from '@/kernel/types';

export interface Mark {
  item: RiverItem;
  x: number; // where the shipment's dot is: its due date, or its expected arrival when it is late
  y: number;
  dueX: number;
  bar?: [number, number]; // the arrival range on a late shipment's row
  beyond: boolean; // expected after the last day shown
  labelX?: number; // where its name starts, when there is room for one
  path: string; // its strand, and the branch out of the stream
}
export interface Band {
  mode: Mode;
  top: number;
  bottom: number;
  center: number;
  stream: number; // shipments in the stream at the left edge
  open: number; // with the past-due ones
  area: string;
  later: string[]; // strands that run on past the last day
  marks: Mark[];
  hidden: number; // late or at risk, with no row of their own because the band is full
}
export interface RiverLayout {
  bands: Band[];
  height: number;
  pitch: number;
  strands: boolean; // false when there are too many to tell apart: the stream is drawn as one shape
}
export interface LayoutOpts {
  days: number[];
  x0: number;
  x1: number;
  stream: number; // height shared by the streams, in px
  maxRows?: number;
  label?: number; // room for a late shipment's name after its row, in px
}

const MAX_STRANDS = 320;
const STEP = 8;
const EASE = 26; // px over which the stream closes behind a shipment that left
const f = (n: number) => n.toFixed(1);
const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Time to pixels, a column per calendar day. */
export function xOf(t: number, o: Pick<LayoutOpts, 'days' | 'x0' | 'x1'>): number {
  const w = (o.x1 - o.x0) / RIVER_DAYS;
  if (t <= o.days[0]) return o.x0;
  for (let i = 0; i < RIVER_DAYS; i++) if (t < o.days[i + 1]) return o.x0 + w * (i + (t - o.days[i]) / (o.days[i + 1] - o.days[i]));
  return o.x1;
}
/** The day under a pixel: PAST left of the first day. */
export const dayAt = (x: number, o: Pick<LayoutOpts, 'x0' | 'x1'>) => Math.max(PAST, Math.min(RIVER_DAYS - 1, Math.floor(((x - o.x0) / (o.x1 - o.x0)) * RIVER_DAYS)));

export function layoutRiver(items: RiverItem[], o: LayoutOpts): RiverLayout {
  const flowing = items.filter((i) => i.day !== PAST).length;
  const pitch = Math.min(5, o.stream / Math.max(1, flowing));
  const strands = flowing <= MAX_STRANDS;
  const row = o.label ? 14 : 11; // named rows need the height of a line of text
  const maxRows = o.maxRows ?? 8;
  const n = Math.ceil((o.x1 - o.x0) / STEP);
  const xs = Array.from({ length: n + 1 }, (_, i) => Math.min(o.x1, o.x0 + i * STEP));
  const bands: Band[] = [];
  let y = 0;
  for (const mode of RIVER_MODES) {
    const own = items.filter((i) => i.mode === mode);
    if (!own.length) continue;
    const past = own.filter((i) => i.day === PAST);
    const flow = own.filter((i) => i.day !== PAST); // by due date
    const N = flow.length;
    const leaveX = flow.filter((i) => i.day < RIVER_DAYS).map((i) => xOf(i.due, o));
    // shipments still in the stream at x, easing down after each departure
    const left = (x: number) => {
      let r = N;
      for (const lx of leaveX) {
        if (lx >= x) break;
        r -= smooth((x - lx) / EASE);
      }
      return r;
    };
    const rs = xs.map(left);
    const half = Math.max(5, (N * pitch) / 2);
    const top = y;
    const center = y + half + 6;
    const strandY = (i: number, r: number) => center + (N - 1 - i + 0.5 - r / 2) * pitch; // i: order of due date
    const strand = (i: number, end: number) => {
      const pts: string[] = [];
      for (let j = 0; j < xs.length && xs[j] < end; j++) pts.push(`${f(xs[j])} ${f(strandY(i, rs[j]))}`);
      const ye = strandY(i, left(end));
      pts.push(`${f(end)} ${f(ye)}`);
      return { d: 'M' + pts.join('L'), y: ye };
    };
    const edge = (sign: number) => xs.map((x, j) => `${f(x)} ${f(center + (sign * rs[j] * pitch) / 2)}`);
    const area = N ? `M${edge(-1).join('L')}L${edge(1).reverse().join('L')}Z` : '';

    // rows under the stream: the first with room, clear of the stream's edge where the branch starts
    const rows: [number, number][][] = [];
    const place = (from: number, to: number, clear: number) => {
      // rows start at the middle, since a thinned stream leaves room, and go so many below its full width
      for (let r = 0; ; r++) {
        const ry = center + 13 + r * row;
        if (ry > center + half + 13 + maxRows * row) return null;
        if (ry < clear + 11) continue;
        const used = (rows[r] ??= []);
        if (used.some(([a, b]) => from < b && to > a)) continue;
        used.push([from, to]);
        return ry;
      }
    };
    const marks: Mark[] = [];
    let hidden = 0;
    let bottom = center + half;
    const branch = (i: RiverItem, order: number | null) => {
      const dueX = xOf(i.due, o);
      const late = i.course === 'late';
      const beyond = late && i.expected >= o.days[RIVER_DAYS];
      const x = late ? Math.max(dueX, xOf(i.expected, o)) : dueX;
      const start = order == null ? o.x0 : late ? dueX : Math.max(o.x0, dueX - 16);
      const bar: [number, number] | undefined = late && i.lo != null && i.hi != null ? [Math.max(start, xOf(i.lo, o)), xOf(i.hi, o)] : undefined;
      const s = order == null || !strands ? null : strand(order, start);
      const from = s?.y ?? center + (left(start) * pitch) / 2;
      const end = Math.max(x, bar?.[1] ?? 0) + 9;
      const labelX = late && o.label && end + o.label <= o.x1 ? end : undefined;
      const ry = place(start - 6, labelX ? end + o.label! : end, center + (left(start) * pitch) / 2);
      if (ry == null) return void hidden++;
      bottom = Math.max(bottom, ry);
      const turn = Math.min(18, Math.max(0, x - start));
      const curve = order == null ? `M${f(start)} ${f(ry)}` : `${s ? s.d : `M${f(start)} ${f(from)}`}C${f(start + turn * 0.6)} ${f(from)} ${f(start + turn * 0.35)} ${f(ry)} ${f(start + turn)} ${f(ry)}`;
      marks.push({ item: i, x, y: ry, dueX, bar, beyond, labelX, path: `${curve}L${f(x)} ${f(ry)}` });
    };
    // the furthest behind get their rows first, so a full band leaves out the least late
    const off: [RiverItem, number | null][] = [];
    past.forEach((i) => off.push([i, null]));
    flow.forEach((i, n2) => {
      if (i.day >= RIVER_DAYS) return;
      if (i.course !== 'ok') return void off.push([i, n2]);
      const x = xOf(i.due, o);
      const s = strand(n2, x);
      marks.push({ item: i, x, y: s.y, dueX: x, beyond: false, path: strands ? s.d : '' });
    });
    const rank = { late: 0, risk: 1, ok: 2 } as const;
    off.sort((a, b) => rank[a[0].course] - rank[b[0].course] || b[0].driftH - a[0].driftH);
    for (const [i, order] of off) branch(i, order);
    const later = strands ? flow.flatMap((i, n2) => (i.day >= RIVER_DAYS ? [strand(n2, o.x1).d] : [])) : [];
    y = Math.max(bottom + 12, top + 46);
    bands.push({ mode, top, bottom: y, center, stream: N, open: own.length, area, later, marks, hidden });
  }
  return { bands, height: y, pitch, strands };
}

/** The mark nearest a point, within reach. */
export function nearest(bands: Band[], x: number, y: number, reach: number, ok: (i: RiverItem) => boolean): Mark | null {
  let best: Mark | null = null;
  let d = reach;
  for (const b of bands)
    for (const m of b.marks) {
      if (!ok(m.item)) continue;
      // anywhere along a branch counts, not only its dot
      const dx = m.item.course === 'late' ? Math.max(0, Math.max(m.dueX - x, x - m.x)) : Math.abs(m.x - x);
      const v = Math.hypot(dx, m.y - y);
      if (v < d) (d = v), (best = m);
    }
  return best;
}
