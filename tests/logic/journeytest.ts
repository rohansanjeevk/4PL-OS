// A shipment as a journey (#1075): time lost adds up to the delay, expected steps never sit in the past, and the
// arrival dots are quantiles of the OS's own past errors.
import { ok, done } from './_ok';
import { arrivalDots, cluster, DOTS, journey, stackDots } from '../../src/kernel/journey';
import { MIN_CAL, type CalErr } from '../../src/kernel/conformal';
import { shipSla } from '../../src/kernel/sla';

const H = 3600_000;
type M = { code: string; plannedAt: number; act?: number; est?: number };
const ship = (ms: M[], now: number) => {
  const acts = ms.filter((m) => m.act != null);
  const carried = acts.length ? acts[acts.length - 1].act! - acts[acts.length - 1].plannedAt : 0;
  const last = ms[ms.length - 1];
  const next = ms[acts.length];
  const c = next && now > next.plannedAt + carried ? now - next.plannedAt : carried;
  return {
    id: 's', createdAt: 0, plannedEta: last.plannedAt, predictedEta: last.act ?? last.plannedAt + c, actualDelivery: last.act, modes: ['road'], events: [], plan: { clientId: 'none' },
    legs: [{ seq: 1, mode: 'road', from: 'A', to: 'B', status: 'active', milestones: ms.map((m) => ({ locationId: 'A', ...m })) }],
  } as any;
};
const s = ship([{ code: 'PICKED_UP', plannedAt: 0, act: 2 * H }, { code: 'DEPARTED', plannedAt: 5 * H, act: 17 * H }, { code: 'ARRIVED', plannedAt: 20 * H, act: 28 * H }, { code: 'DELIVERED', plannedAt: 30 * H }], 30 * H);
const j = journey(s, 30 * H);
ok('time lost is the change in delay from one reported step to the next', j.steps.map((x) => x.lostH).join() === '2,10,-4,', j.steps.map((x) => x.lostH).join());
ok('the losses add up to the delay at the last reported step', j.steps.reduce((a, x) => a + (x.lostH ?? 0), 0) === j.steps[2].delayH);
ok('the worst stretch is named with the step before it', j.worst?.code === 'DEPARTED' && j.worst.since === 'PICKED_UP');
ok('an expected step has no time lost, and nothing is over yet', j.steps[3].lostH === null && !j.steps[3].reported && j.over === null);
const late = journey(ship([{ code: 'PICKED_UP', plannedAt: 0, act: 2 * H }, { code: 'DEPARTED', plannedAt: 5 * H }, { code: 'DELIVERED', plannedAt: 9 * H }], 12 * H), 12 * H);
ok('a step past its expected time runs over up to now, apart from the measured losses', late.over?.hours === 5 && late.over.from === 7 * H && late.worst?.lostH === 2);
ok('expected steps are never in the past or out of order', late.steps[1].at >= 12 * H && late.steps[2].at >= late.steps[1].at);
const gap = journey(ship([{ code: 'PICKED_UP', plannedAt: 0 }, { code: 'DEPARTED', plannedAt: 5 * H, act: 5 * H }, { code: 'DELIVERED', plannedAt: 90 * H }], 50 * H), 50 * H);
ok('a step nobody reported before a reported one is a gap, not a wait', gap.over === null && !gap.steps[0].overdue && gap.steps[0].at < 50 * H);
ok('on plan, no stretch is named', journey(ship([{ code: 'PICKED_UP', plannedAt: 0, act: 0 }, { code: 'DELIVERED', plannedAt: 9 * H }], H), H).worst === null);

const errs: CalErr[] = Array.from({ length: 100 }, (_, i) => ({ sid: 'e' + i, mode: 'road', bucket: 'd1', errH: i - 20, deliveredAt: i }));
const now = 1000 * H;
const o = ship([{ code: 'PICKED_UP', plannedAt: now - 5 * H, act: now - 5 * H }, { code: 'DELIVERED', plannedAt: now + 20 * H }], now);
const a = arrivalDots(o, errs, now)!;
ok('twenty equally likely times, earliest first', a.times.length === DOTS && a.times.every((t, i) => !i || t >= a.times[i - 1]));
ok('no dot falls before now', a.times[0] > now);
ok('the middle of the dots is the middle of the errors kept', Math.abs((a.times[9] + a.times[10]) / 2 - (now + 50 * H)) < 4 * H, String((a.times[10] - now) / H));
ok('late dots are those past the plan plus the shipment’s own allowance', a.lateFrom === o.plannedEta + shipSla(o).etaDriftH * H && a.late === a.times.filter((t) => t > a.lateFrom).length && a.late > 0);
ok('too few errors, another mode, or a delivered shipment: no dots', arrivalDots(o, errs.slice(0, MIN_CAL - 1), now) === null && arrivalDots({ ...o, modes: ['air'] }, errs, now) === null && arrivalDots({ ...o, actualDelivery: now }, errs, now) === null);
const far = errs.map((e) => ({ ...e, bucket: 'far' }));
ok('too few at this distance: the mode’s errors, and it says so', arrivalDots(o, far, now)?.from === 'mode' && a.from === 'bucket');

const one = stackDots(Array(20).fill(100), 60);
ok('a single stack shrinks to fit its height', one.rows === 20 && one.rows * one.d <= 60);
ok('spread dots keep their size on one row', stackDots([0, 20, 40], 60).rows === 1 && stackDots([0, 20, 40], 60).d === 8);
const wall = stackDots([90, 97, 99, 101, 104], 60, 100);
ok('no dot straddles the line where late begins', wall.at.every((p, i) => (i < 3 ? p.x + wall.d / 2 <= 100 : p.x - wall.d / 2 >= 100)) && wall.at[3].row === 0);
ok('marks that would overlap are drawn as one, and none is lost', cluster([{ x: 0 }, { x: 5 }, { x: 40 }], 14).map((c) => c.items.length).join() === '2,1');
done();
