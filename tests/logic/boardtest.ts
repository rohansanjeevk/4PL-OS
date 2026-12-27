// Personal boards: pins, order and sharing replay from events per person; a chart can be built from a plain
// question by rule, counting the matching shipments by the dimension asked for.
import { ok, done } from './_ok';
import { moved, projectBoards } from '../../src/kernel/boards';
import { questionView } from '../../src/kernel/boardquestion';
import { project } from '../../src/kernel/projector';
import { makePlan, creationEvent } from '../../src/kernel/sim';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const ev = (o: Record<string, unknown>, t: number) => ({ recordedAt: t, ...o }) as unknown as { type: string; recordedAt: number };
const b = projectBoards([
  ev({ type: 'BOARD_PINNED', owner: 'u1', pinId: 'a', title: 'A', view: { kind: 'question', q: 'late by carrier' } }, 1),
  ev({ type: 'BOARD_PINNED', owner: 'u1', pinId: 'b', title: 'B', view: { kind: 'module', moduleId: 'm1' } }, 2),
  ev({ type: 'BOARD_PINNED', owner: 'u1', pinId: 'c', title: 'C', view: { kind: 'question', q: 'x' } }, 3),
  ev({ type: 'BOARD_PINNED', owner: 'u2', pinId: 'z', title: 'Z', view: { kind: 'question', q: 'y' } }, 4),
  ev({ type: 'BOARD_ORDERED', owner: 'u1', order: ['c', 'a', 'b'] }, 5),
  ev({ type: 'BOARD_UNPINNED', owner: 'u1', pinId: 'a' }, 6),
  ev({ type: 'BOARD_SHARED', owner: 'u2', shared: true }, 7),
]);
ok('each person has their own board', b.get('u1')!.pins.length === 2 && b.get('u2')!.pins.length === 1);
ok('order and unpin replay', b.get('u1')!.pins.map((p) => p.id).join() === 'c,b');
ok('sharing is per board, off by default', b.get('u2')!.shared && !b.get('u1')!.shared);
ok('moving a pin up and down', moved(['a', 'b', 'c'], 'c', -1).join() === 'a,c,b' && moved(['a', 'b'], 'a', -1).join() === 'a,b');

const now = Date.UTC(2026, 11, 16, 10);
const H = 3600_000;
const evs: KernelEvent[] = [];
for (let i = 0; i < 80; i++) {
  const p = makePlan(i, 99, now, 0);
  evs.push(creationEvent(p.id, { ...p.plan, ref: `4PL-2612-${String(i).padStart(4, '0')}` }, p.createdAt));
}
const ships: ShipmentState[] = [...project(evs, now).values()].map((s, i) => (i % 4 === 0 ? { ...s, driftH: 100, predictedEta: s.plannedEta + 100 * H } : { ...s, driftH: 0 }));
const v = questionView('late shipments by carrier', ships, [], now);
ok('a question becomes counts by the dimension asked for', v.kind === 'bar' && v.dim === 'carrier' && v.bars!.reduce((a, x) => a + x.value, 0) === v.matched && v.matched === ships.filter((s) => s.driftH === 100).length);
ok('the title says what was read', /late/i.test(v.title) && /by carrier/.test(v.title));
const w = questionView('Kestrel shipments by week', ships, [], now);
ok('by week gives a line', w.kind === 'line' && w.points!.length > 0 && w.matched === ships.filter((s) => s.plan.clientId === 'KES').length);
ok('no dimension named: by client, or by lane for one client', questionView('late shipments', ships, [], now).dim === 'client' && questionView('Kestrel late', ships, [], now).dim === 'lane');
done();
