// Engraved Ledger's Tower (#1506), where everything goes, with no drawing in it. One engraved line is one open shipment. It runs from
// the left to the day it is due, swells there and stops; a late one stays swollen to the day it is expected. The lines lie in order
// of due date, so the ends make a stair: a tall step is a busy day. Those with an open exception stand above the rest, cut deep.
// When there are too many, one line is 2, 5, 10 or more shipments everywhere in the picture, and a part of one is thinner.
import { PAST, RIVER_DAYS, inStretch, type RiverItem } from '@/kernel/arrivalsriver';
import type { Need } from '@/kernel/towerscene';
import type { Crate, Paint } from './waterLayout';

export interface EngravedLayout {
  crates: Crate[]; // each the swell of its line; the line comes to it from the left
  each: number;
  height: number;
  colW: number;
  split: number;
  up: number;
  down: number;
}
export interface EngravedOpts {
  x0: number;
  x1: number;
  upper: number; // the most height for those with an open exception
  lower: number; // and for the rest
}
const STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
const MOST = 600;
const ORDER: Paint[] = ['past', 'late', 'risk', 'ok'];
const GAP = 30; // between the two, for the words

export function layoutEngraved(items: RiverItem[], needs: Map<string, Need>, o: EngravedOpts): EngravedLayout {
  const colW = (o.x1 - o.x0) / RIVER_DAYS;
  const shown = items.filter((i) => inStretch(i.day, null));
  const groups = new Map<string, { day: number; up: boolean; paint: Paint; items: RiverItem[] }>();
  let up = 0;
  for (const i of shown) {
    const n = needs.get(i.id);
    if (n) up++;
    const paint: Paint = n?.past ? 'past' : i.course;
    const key = `${i.day}|${!!n}|${paint}`;
    const g = groups.get(key);
    if (g) g.items.push(i);
    else groups.set(key, { day: i.day, up: !!n, paint, items: [i] });
  }
  const sorted = [...groups.values()].sort((a, b) => a.day - b.day || ORDER.indexOf(a.paint) - ORDER.indexOf(b.paint));
  const rows = (above: boolean, each: number) => sorted.reduce((n, g) => n + (g.up === above ? Math.ceil(g.items.length / each) : 0), 0);
  const each = STEPS.find((e) => rows(true, e) + rows(false, e) <= MOST && rows(true, e) * 5 <= o.upper && rows(false, e) * 2 <= o.lower) ?? STEPS[STEPS.length - 1];
  const pitch = { up: Math.min(13, o.upper / Math.max(1, rows(true, each))), down: Math.min(4, o.lower / Math.max(1, rows(false, each))) };
  const crates: Crate[] = [];
  let y = 4;
  let split = 0;
  for (const above of [true, false]) {
    const h = above ? pitch.up : pitch.down;
    for (const g of sorted) {
      if (g.up !== above) continue;
      const mid = g.day === PAST ? o.x0 - colW / 2 : o.x0 + colW * (g.day + 0.5);
      const list = above ? [...g.items].sort((a, b) => needs.get(a.id)!.due - needs.get(b.id)!.due) : g.items;
      for (let i = 0; i < list.length; i += each) {
        const its = list.slice(i, i + each);
        const share = its.length / each;
        const thick = Math.max(0.8, h * (above ? 0.8 : 0.72) * share);
        const w = colW * 0.9;
        crates.push({ key: each === 1 ? its[0].id : `${g.day}|${above}|${g.paint}|${i}`, day: g.day, up: above, paint: g.paint, x: mid - w / 2, y: y + (h - thick) / 2, w, h: thick, items: its });
        y += h;
      }
    }
    if (above) {
      split = crates.length ? y + 5 : y;
      y = split + GAP;
    }
  }
  return { crates, each, height: y + 6, colW, split, up, down: shown.length - up };
}
