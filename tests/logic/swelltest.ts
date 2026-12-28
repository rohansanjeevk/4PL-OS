// The Waterline's shipment scene (#1506): the water rises over the arrivals the chart draws, and only over those.
import { DOTS, type ArrivalDots, type JourneyModel } from '@/kernel/journey';
import { apart, layoutSwell } from '@/ui/viz/swellLayout';
import { ok, done } from './_ok';

const now = Date.UTC(2026, 11, 28, 6);
const D = 24 * 3600_000;
const m = { steps: [{ at: now - 20 * D, planned: now - 21 * D }, { at: now + 9 * D, planned: now + 8 * D }], legs: [], worst: null, over: null } as unknown as JourneyModel;
const dots = (spread: number): ArrivalDots => {
  const times = Array.from({ length: DOTS }, (_, i) => now + 9 * D + ((i - 9.5) / 10) * spread * D);
  const lateFrom = now + 9 * D;
  return { times, n: 60, from: 'mode', lateFrom, late: times.filter((t) => t > lateFrom).length };
};
for (const w of [560, 326])
  for (const spread of [0.1, 1, 4]) {
    const a = dots(spread);
    const L = layoutSwell(m, a, { w, pad: 16, air: 104, now, planned: now + 8 * D, delivered: null });
    const where = `${w} px, arrivals ${spread * 2} days apart`;
    ok(`${where}: one float for each arrival, as many late as the chart has`, L.floats.length === DOTS && L.floats.filter((f) => f.late).length === a.late);
    ok(`${where}: every float is in the water`, L.floats.every((f) => (L.rise[Math.round(f.x)] ?? 0) >= f.up + f.r - 0.5));
    ok(`${where}: the water stays inside the picture`, Math.max(...L.rise) <= 104, String(Math.max(...L.rise)));
    ok(`${where}: everything is on the axis, and what is ahead has over half of it`, L.floats.every((f) => f.x >= 0 && f.x <= w) && L.nowX >= 0 && L.nowX < w / 2, String(L.nowX));
    ok(`${where}: it is flat well before the first arrival`, L.rise[0] === 0);
    ok(`${where}: it says that the start is not in the picture`, L.cut);
  }
const o = { w: 560, pad: 16, air: 104, now, planned: now + 8 * D };
ok('too little history: flat water, no floats', ((L) => !L.floats.length && L.rise.every((h) => h === 0))(layoutSwell(m, null, { ...o, delivered: null })));
ok('delivered: flat water, and the whole journey', ((L) => !L.floats.length && L.rise.every((h) => h === 0) && !L.cut)(layoutSwell(m, dots(1), { ...o, delivered: now - D })));
ok('labels never touch, and the last one stays', apart([{ x: 10, w: 40 }, { x: 30, w: 40 }, { x: 100, w: 40 }, { x: 120, w: 40 }]).map((p) => p.x).join() === '10,120');
done();
