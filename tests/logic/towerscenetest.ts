// The Waterline's Tower scene (#1506): which shipments float and what one box stands for, with 95 shipments and 10,000.
import { RIVER_DAYS, type RiverItem } from '@/kernel/arrivalsriver';
import { needsBy, soonest } from '@/kernel/towerscene';
import type { ExceptionState } from '@/kernel/types';
import { layoutWater } from '@/ui/viz/waterLayout';
import { ok, done } from './_ok';

const now = Date.UTC(2026, 11, 28, 6);
const H = 3600_000;
const exc = (id: string, shipmentId: string, state: ExceptionState['state'], dueH: number) => ({ id, shipmentId, state, title: id, ackDueAt: now + dueH * H, resolveDueAt: now + dueH * H, severity: 'high', openedAt: now - H }) as unknown as ExceptionState;
const item = (n: number, day: number, course: RiverItem['course']) => ({ id: `S${n}`, ref: `4PL-2612-${n}`, day, course, due: now + day * 24 * H }) as RiverItem;

const needs = needsBy([exc('a', 'S1', 'open', -5), exc('b', 'S1', 'open', 3), exc('c', 'S2', 'acknowledged', 4), exc('d', 'S3', 'resolved', -9), exc('e', 'S4', 'cleared', -9), exc('f', 'S5', 'open', -50)], now);
ok('open and acknowledged exceptions count, resolved and cleared do not', [...needs.keys()].sort().join() === 'S1,S2,S5');
ok('a shipment goes by its soonest clock, and says how many more are open', needs.get('S1')!.title === 'a' && needs.get('S1')!.past && needs.get('S1')!.more === 1);
ok('time left is not past the clock', !needs.get('S2')!.past);
const few = [item(1, 0, 'late'), item(2, 3, 'risk'), item(3, 3, 'ok'), item(4, -1, 'late'), item(5, RIVER_DAYS, 'late'), item(6, 3, 'ok')];
ok('the longest past its clock is named first, also when it is due after the days shown', soonest(few, needs, 3).map((i) => i.id).join() === 'S5,S1,S2');

const O = { x0: 144, x1: 1340, air: 150, least: 44, water: 240 };
const small = layoutWater(few, needs, O);
ok('one box is one shipment, and one due later is not drawn', small.each === 1 && small.crates.length === 5 && !small.crates.some((c) => c.items[0].id === 'S5'));
ok('only shipments with an open exception are above the water', small.crates.every((c) => c.up === needs.has(c.items[0].id)) && small.up === 2 && small.down === 3);
ok('red is for past its clock and nothing else', small.crates.filter((c) => c.paint === 'past').map((c) => c.key).join() === 'S1');

for (const [n, name] of [[95, '95 shipments'], [10_000, '10,000 shipments']] as const)
  for (const [w, size, o] of [[1364, 'a computer', O], [326, 'a phone', { x0: 78, x1: 306, air: 150, least: 56, water: 160, doors: true }]] as const) {
    const items = Array.from({ length: n }, (_, i) => item(i, (i * 7) % 15 - 1, i % 9 === 0 ? 'late' : i % 4 === 0 ? 'risk' : 'ok'));
    const open = needsBy(items.filter((_, i) => i % 5 === 0).map((i, k) => exc(`x${i.id}`, i.id, 'open', k % 3 ? -2 : 9)), now);
    const L = layoutWater(items, open, o);
    const where = `${name} on ${size}`;
    ok(`${where}: every shipment is in exactly one box`, new Set(L.crates.flatMap((c) => c.items.map((i) => i.id))).size === n && L.crates.reduce((t, c) => t + c.items.length, 0) === n);
    ok(`${where}: no box holds more than one box stands for, and none mixes two kinds`, L.crates.every((c) => c.items.length <= L.each && c.items.every((i) => i.day === c.day && open.has(i.id) === c.up)));
    ok(`${where}: a full box is full width, a part of one is shorter`, L.crates.every((c) => c.items.length === L.each || c.w < Math.max(...L.crates.filter((d) => d.up === c.up).map((d) => d.w)) || c.w === 3));
    ok(`${where}: every box is inside the picture`, L.crates.every((c) => c.x >= 0 && c.x + c.w <= w && c.y >= 0 && c.y + c.h <= L.height));
    ok(`${where}: 600 boxes at most`, L.crates.length <= 600, `${L.crates.length} boxes, ${L.each} each`);
    ok(`${where}: under the water stays under it`, L.crates.every((c) => c.up || c.y >= L.waterY));
  }
const phone = layoutWater(few, needs, { x0: 78, x1: 306, air: 150, least: 56, water: 160, doors: true });
ok('on a phone a floating box is at least 12 px high and wide', phone.crates.every((c) => !c.up || (c.w >= 12 && c.h >= 12)), JSON.stringify(phone.crates.map((c) => [c.w, c.h])));
done();
