// The Waterline's Tower (#1506), where everything goes, with no drawing in it: this is what a drawing on the graphics card
// will read too. A column for each day a shipment is due, the days of the arrivals river. Above the water, the shipments
// with an open exception, those past their clock on top. Under it, resting on the bed, the ones with nothing open.
// One box is one shipment. When they do not fit, one box is 2, 5, 10 or more of them everywhere in the picture, so two
// columns can still be compared, and a box that is not full is drawn as short as its share.
import { PAST, RIVER_DAYS, inStretch, type RiverItem } from '@/kernel/arrivalsriver';
import type { Need } from '@/kernel/towerscene';

/** past: an open exception past its clock. The others say how the shipment itself stands. */
export type Paint = 'past' | 'late' | 'risk' | 'ok';
export interface Crate {
  key: string;
  day: number;
  up: boolean; // above the water
  paint: Paint;
  x: number;
  y: number;
  w: number;
  h: number;
  items: RiverItem[]; // one, unless a box stands for several
  at?: number; // the day it is due, across, when that is not the middle of the mark
  open?: boolean; // it goes on after the days shown
}
export interface WaterLayout {
  crates: Crate[];
  each: number; // shipments a full box stands for
  waterY: number;
  height: number;
  colW: number;
  up: number; // shipments above the water
  down: number;
}
export interface WaterOpts {
  x0: number;
  x1: number;
  air: number; // the most room above the water for boxes, in px
  least: number; // and the least
  water: number; // the most depth
  /** a column is too narrow for a container's long side: those above the water are drawn from the door end, nearly square */
  doors?: boolean;
}

const STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
const UP: Paint[] = ['ok', 'risk', 'late', 'past']; // from the water up
const DOWN: Paint[] = ['ok', 'risk', 'late']; // from the bed up
const GAP = 1.5;
const RATIO = 4.7; // a 40 ft container, long side on
const MOST = 600; // boxes in the whole picture: more is slow to draw and too many to read
const DRAUGHT = 0.16; // how much of the lowest box is in the water

export function layoutWater(items: RiverItem[], needs: Map<string, Need>, o: WaterOpts): WaterLayout {
  const colW = (o.x1 - o.x0) / RIVER_DAYS;
  const shown = items.filter((i) => inStretch(i.day, null));
  const piles = new Map<string, { day: number; up: boolean; paint: Paint; items: RiverItem[] }>();
  let up = 0;
  for (const i of shown) {
    const n = needs.get(i.id);
    if (n) up++;
    const paint: Paint = n?.past ? 'past' : i.course;
    const k = `${i.day}|${n ? 'up' : 'down'}|${paint}`;
    const p = piles.get(k);
    if (p) p.items.push(i);
    else piles.set(k, { day: i.day, up: !!n, paint, items: [i] });
  }
  // the most boxes on any one day, above the water or under it
  const most = (above: boolean, each: number) => {
    const n = new Map<number, number>();
    for (const p of piles.values()) if (p.up === above) n.set(p.day, (n.get(p.day) ?? 0) + Math.ceil(p.items.length / each));
    return Math.max(0, ...n.values());
  };
  const size = (across: number, above: boolean) => {
    const w = (Math.min(colW, 118) * 0.88 - GAP * (across - 1)) / across;
    return { across, w, h: o.doors && above ? Math.min(15, w * 0.92) : Math.max(o.doors ? 5 : 4.5, Math.min(19, w / RATIO)), wide: across * w + (across - 1) * GAP };
  };
  // the largest boxes that fit: those above the water may be larger than those under it, but one box means the same in both
  const fit = (above: boolean, each: number) => {
    const n = most(above, each);
    for (const a of [1, 2, 3, 4]) {
      const z = size(a, above);
      if ((a === 1 || z.w >= 14) && Math.ceil(n / a) * (z.h + GAP) <= (above ? o.air : o.water - 34)) return z;
    }
    return null;
  };
  let each = STEPS[STEPS.length - 1];
  let big = size(1, true);
  let small = size(1, false);
  for (const e of STEPS) {
    if ([...piles.values()].reduce((n, p) => n + Math.ceil(p.items.length / e), 0) > MOST) continue;
    const [a, b] = [fit(true, e), fit(false, e)];
    if (!a || !b) continue;
    each = e;
    big = a;
    small = b;
    break;
  }
  // the sky is as high as its tallest pile
  const waterY = Math.max(o.least, Math.ceil(most(true, each) / big.across) * (big.h + GAP) + 6);
  // and the water as deep as its tallest pile, with room above it for the words
  const bed = waterY + Math.min(o.water, Math.max(o.water / 2, Math.ceil(most(false, each) / small.across) * (small.h + GAP) + 48));
  const crates: Crate[] = [];
  for (let day = PAST; day < RIVER_DAYS; day++) {
    // past due stands at the right of its wider column, beside today
    const mid = day === PAST ? o.x0 - colW / 2 : o.x0 + colW * (day + 0.5);
    for (const above of [true, false]) {
      const { across, w, h, wide } = above ? big : small;
      const left = mid - wide / 2;
      let n = 0;
      for (const paint of above ? UP : DOWN) {
        const p = piles.get(`${day}|${above ? 'up' : 'down'}|${paint}`);
        if (!p) continue;
        // the soonest clock goes on top of its paint
        const list = above ? [...p.items].sort((a, b) => needs.get(b.id)!.due - needs.get(a.id)!.due) : p.items;
        for (let i = 0; i < list.length; i += each) {
          const its = list.slice(i, i + each);
          const row = Math.floor(n / across);
          const foot = above ? waterY + h * DRAUGHT : bed - 4;
          crates.push({ key: each === 1 ? its[0].id : `${day}|${above}|${paint}|${i}`, day, up: above, paint, x: left + (n % across) * (w + GAP), y: foot - (row + 1) * h - row * GAP, w: Math.max(3, (w * its.length) / each), h, items: its });
          n++;
        }
      }
    }
  }
  return { crates, each, waterY, height: bed, colW, up, down: shown.length - up };
}
