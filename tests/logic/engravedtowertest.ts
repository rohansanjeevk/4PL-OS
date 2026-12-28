// Engraved Ledger's Tower (#1506): one line for each shipment, in order of due date, those with an open exception in a block of
// their own, and a late one as long as it is late. With 95 shipments and 10,000, at both widths.
import { PAST, RIVER_DAYS, type RiverItem } from '@/kernel/arrivalsriver';
import type { Need } from '@/kernel/towerscene';
import { layoutEngraved } from '@/ui/viz/engravedLayout';
import { ok, done } from './_ok';

const D = 24 * 3600_000;
const t0 = Date.UTC(2026, 11, 28);
const days = Array.from({ length: RIVER_DAYS + 1 }, (_, i) => t0 + i * D);
const item = (n: number, day: number, course: RiverItem['course'], lateBy = 0) => ({ id: `S${n}`, ref: `R${n}`, day, course, due: t0 + (day + 0.5) * D, expected: t0 + (day + 0.5 + lateBy) * D }) as RiverItem;
const need = (past: boolean, due = t0): Need => ({ title: 'x', due, past, more: 0 });
const DESK = { days, x0: 144, x1: 1344, upper: 215, lower: 280 };
const PHONE = { days, x0: 78, x1: 306, upper: 180, lower: 170 };

const few = [item(1, 0, 'late', 3), item(2, 3, 'risk'), item(3, 3, 'ok'), item(4, PAST, 'late', 2), item(5, 12, 'late', 9), item(6, 5, 'late', 2), item(7, RIVER_DAYS, 'late', 1)];
const needs = new Map([['S1', need(true)], ['S2', need(false)], ['S5', need(false)], ['S4', need(false)], ['S7', need(true)]]);
const L = layoutEngraved(few, needs, DESK);
const of = (id: string) => L.crates.find((c) => c.key === id)!;
const mid = (d: number) => 144 + ((1200 / RIVER_DAYS) * (d + 0.5));
ok('one line is one shipment, and one due later is not drawn', L.each === 1 && L.crates.length === 6 && L.up === 4 && L.down === 2);
ok('only shipments with an open exception are over the rule', L.crates.every((c) => c.up === needs.has(c.key) && (c.up ? c.y + c.h <= L.split : c.y >= L.split)));
ok('a late one starts at its due day and ends on the day it is expected', Math.abs(of('S1').at! - mid(0)) < 1e-6 && Math.abs(of('S1').x + of('S1').w - (mid(3) + (1200 / RIVER_DAYS) * 0.45)) < 1e-6);
ok('expected after the days shown: it runs to the edge, and says it is open', of('S5').open === true && of('S5').x + of('S5').w === 1344);
ok('only lines cut deep are drawn long', of('S6').at === undefined && Math.abs(of('S6').x + of('S6').w / 2 - mid(5)) < 1e-6);
ok('one that is not late has no length', of('S2').at === undefined);

for (const [n, name] of [[95, '95 shipments'], [10_000, '10,000 shipments']] as const)
  for (const [size, o] of [['a computer', DESK], ['a phone', PHONE]] as const) {
    const items = Array.from({ length: n }, (_, i) => item(i, ((i * 7) % 15) - 1, i % 9 === 0 ? 'late' : i % 4 === 0 ? 'risk' : 'ok', i % 9 === 0 ? 1 + (i % 5) : 0));
    const open = new Map(items.filter((_, i) => i % 5 === 0).map((i, k) => [i.id, need(k % 3 > 0, t0 + k)]));
    const A = layoutEngraved(items, open, o);
    const where = `${name} on ${size}`;
    ok(`${where}: every shipment is on exactly one line`, new Set(A.crates.flatMap((c) => c.items.map((i) => i.id))).size === n && A.crates.reduce((t, c) => t + c.items.length, 0) === n);
    ok(`${where}: no line holds two kinds, or more than one line stands for`, A.crates.every((c) => c.items.length <= A.each && c.items.every((i) => i.day === c.day && open.has(i.id) === c.up)));
    ok(`${where}: 600 lines at most, all inside the picture`, A.crates.length <= 600 && A.crates.every((c) => c.x >= 0 && c.x + c.w <= o.x1 + 20 && c.y >= 0 && c.y + c.h <= A.height), `${A.crates.length} lines, ${A.each} each, ${A.height.toFixed(0)} px`);
    for (const above of [true, false]) {
      const block = A.crates.filter((c) => c.up === above);
      ok(`${where}: the ${above ? 'upper' : 'lower'} lines make a stair`, block.every((c, i) => !i || (c.day >= block[i - 1].day && c.y > block[i - 1].y)));
    }
    ok(`${where}: each day has a way in, and no wedge of them when packed`, new Set(A.crates.filter((c) => A.led.has(c.key)).map((c) => `${c.up}${c.day}`)).size === new Set(A.crates.map((c) => `${c.up}${c.day}`)).size && (n < 100 || A.led.size < A.crates.length / 2));
    const full = Math.max(...A.crates.filter((c) => c.at == null).map((c) => c.w));
    ok(`${where}: a line that is not full is shorter, not thinner`, A.crates.every((c) => c.at != null || c.items.length === A.each || c.w < full) && new Set(A.crates.filter((c) => c.up).map((c) => c.h.toFixed(6))).size === 1);
    ok(`${where}: a line for several has no lateness of its own`, A.each === 1 || A.crates.every((c) => c.at == null));
  }
done();
