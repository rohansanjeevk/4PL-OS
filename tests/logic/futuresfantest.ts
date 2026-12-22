// The twin's futures fan (#834): where a shipment stands, the 5% paths and their day shares, the lever
// slider steps, and the span the picture needs — the boundaries of src/kernel/futuresfan.ts, directly.
import { ok, done } from './_ok';
import { standsAtH, dayShares, fanOf, leverSteps, fanChange, shownPaths, fanSpan, daysIn, type Fan, type FanPath } from '../../src/kernel/futuresfan';
import type { Candidate } from '../../src/kernel/mitigate';
import type { Quant } from '../../src/kernel/twin';

const H = 36e5;
const D = 864e5;
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

// ---------- standsAtH: delay at the last reported milestone ----------
ok('no legs stands at zero', standsAtH({ legs: [] }) === 0);
ok('no actuals yet stands at zero', standsAtH({ legs: [{ milestones: [{ plannedAt: 0 }, { plannedAt: D, act: null }] }] } as never) === 0);
ok('a late actual reads in hours past plan', standsAtH({ legs: [{ milestones: [{ plannedAt: 0, act: 6 * H }] }] } as never) === 6);
ok('an early actual reads negative', standsAtH({ legs: [{ milestones: [{ plannedAt: 10 * H, act: 7 * H }] }] } as never) === -3);
ok(
  'the last reported milestone wins, across legs, not the worst',
  standsAtH({
    legs: [
      { milestones: [{ plannedAt: 0, act: 30 * H }, { plannedAt: D }] },
      { milestones: [{ plannedAt: 2 * D, act: 2 * D + 2 * H }] },
    ],
  } as never) === 2,
);

// ---------- fanOf: 21 paths from the quantile grid ----------
const eta = 10 * D;
const grid = Array.from({ length: 21 }, (_, i) => -10 + i * 2); // -10h .. +30h in 2h steps
const quant: Quant = { pLate: 0.45, p50: 10, p90: 26, grid };
const fan = fanOf(quant, { now: eta - 48 * H, plannedEta: eta, startH: 4, lateH: 10 });
ok('one path per 5% of the futures, q from 0 to 1', fan.paths.length === 21 && fan.paths[0].q === 0 && fan.paths[20].q === 1 && near(fan.paths[1].q, 0.05));
ok('a path lands at the planned ETA plus its delay', fan.paths[0].at === eta - 10 * H && fan.paths[20].at === eta + 30 * H);
ok('median, 10% and 90% paths are picked off the grid', fan.median.delayH === 10 && fan.lo.delayH === -6 && fan.hi.delayH === 26);
ok('exactly at the late allowance is not late; past it is', fan.median.late === false && fan.paths[11].late === true && fan.paths[9].late === false);
ok('now, start, ETA, allowance and pLate pass through', fan.now === eta - 48 * H && fan.startH === 4 && fan.plannedEta === eta && fan.lateH === 10 && fan.pLate === 0.45);
ok('the day shares of a whole fan add up to all the futures', near(fan.days.reduce((a, d) => a + d.share, 0), 1));
ok('day shares come out in day order', fan.days.every((d, i) => i === 0 || d.day > fan.days[i - 1].day));

// ---------- dayShares: spreading each 5% across the days it spans ----------
const path = (q: number, at: number): FanPath => ({ q, delayH: 0, at, late: false });
ok('no paths, no days', dayShares([]).length === 0 && dayShares([path(0, 0)]).length === 0);
const split = dayShares([path(0, 12 * H), path(1, 36 * H)]); // noon day 0 to noon day 1
ok('an interval spanning midnight splits its share across both days', split.length === 2 && split[0].day === 0 && near(split[0].share, 0.5) && split[1].day === D && near(split[1].share, 0.5));
const sameDay = dayShares([path(0, 2 * H), path(0.5, 5 * H), path(1, 5 * H)]);
ok('paths inside one day give that day the whole share', sameDay.length === 1 && sameDay[0].day === 0 && near(sameDay[0].share, 1));
const instant = dayShares([path(0, D + 5), path(0.25, D + 5), path(1, D + 5)]);
ok('paths at the same instant still count, on their day', instant.length === 1 && instant[0].day === D && near(instant[0].share, 1));
const backwards = dayShares([path(0, 36 * H), path(1, 12 * H)]);
ok('a backwards interval lands on its starting day', backwards.length === 1 && backwards[0].day === D && near(backwards[0].share, 1));

// ---------- leverSteps: none, then each lever added cheapest first ----------
const cand = (kind: Candidate['kind'], legSeq: number, costInr: number, where: string): Candidate => ({
  id: `${kind}-${legSeq}`, kind, sid: 's1', ref: '4PL-1', clientId: 'KES', legSeq, costInr, where, co2Kg: 0, uses: [],
});
ok('no levers open: only the as-things-stand step', leverSteps([]).length === 1 && leverSteps([])[0].label === 'No lever: as things stand' && leverSteps([])[0].costInr === 0 && leverSteps([])[0].levers.length === 0);
const cands = [cand('EXPRESS_ROAD', 3, 9000, 'the final leg'), cand('PRIORITY_CUSTOMS', 2, 4000, 'customs'), cand('HOT_BOX', 1, 4000, 'the terminal')];
const steps = leverSteps(cands);
ok('one step per lever plus the none step', steps.length === 4);
ok('cheapest first, cost ties broken by leg order', steps[1].levers[0].kind === 'HOT_BOX' && steps[2].levers[1].kind === 'PRIORITY_CUSTOMS' && steps[3].levers[2].kind === 'EXPRESS_ROAD');
ok('levers accumulate and so does the cost', steps[3].levers.length === 3 && steps[1].costInr === 4000 && steps[2].costInr === 8000 && steps[3].costInr === 17000);
ok('the first lever is named plainly, later ones as additions', steps[1].label === 'Priority discharge at the terminal' && steps[2].label === '+ Priority customs clearance at customs' && steps[3].label === '+ Express final leg at the final leg');
ok('the candidates handed in are not reordered', cands[0].kind === 'EXPRESS_ROAD' && cands[1].kind === 'PRIORITY_CUSTOMS');

// ---------- fanChange, shownPaths ----------
const leverFan = fanOf({ ...quant, pLate: 0.2, grid: grid.map((d) => d - 6) }, { now: eta - 48 * H, plannedEta: eta, startH: 4, lateH: 10 });
const change = fanChange(fan, leverFan);
ok('a lever that pulls every future 6h earlier reads as -6h at median and 90%', change.medianH === -6 && change.hiH === -6 && near(change.pLate, -0.25));
ok('no change against itself', fanChange(fan, fan).pLate === 0 && fanChange(fan, fan).medianH === 0 && fanChange(fan, fan).hiH === 0);
const shown = shownPaths(fan);
ok('the picture draws 5% to 95%, leaving the single extremes off', shown.length === 19 && near(shown[0].q, 0.05) && near(shown[shown.length - 1].q, 0.95));

// ---------- fanSpan: the x range both fans need ----------
const span = fanSpan(null, fan, undefined);
ok('null and undefined fans are ignored', span.from === eta - 48 * H);
ok('the span runs to the latest drawn path plus a 6h margin floor', span.to === eta + 28 * H + 6 * H);
const wide = fanOf(quant, { now: eta - 1000 * H, plannedEta: eta, startH: 4, lateH: 10 });
ok('a wide span gets a 4% margin instead of the floor', near(fanSpan(wide).to, eta + 28 * H + 0.04 * 1028 * H));
const passed = fanOf(quant, { now: eta + 5 * H, plannedEta: eta, startH: 4, lateH: 40 });
ok('once the ETA has passed the span starts at the ETA, and the late allowance can set the end', fanSpan(passed).from === eta && fanSpan(passed).to === eta + 40 * H + 6 * H);
ok('two fans share the wider of their spans', fanSpan(fan, wide).from === eta - 1000 * H && near(fanSpan(fan, wide).to, fanSpan(wide).to));

// ---------- daysIn: day shares inside the span ----------
const withDays: Fan = { ...fan, days: [{ day: 0, share: 0.5 }, { day: D, share: 0.3 }, { day: 2 * D, share: 0.2 }] };
const inside = daysIn(withDays, { from: 0, to: 2 * D });
ok('a day starting exactly at the span end is after it, not in it', inside.days.length === 2 && near(inside.after, 0.2));
ok('a span covering every day leaves nothing after', daysIn(withDays, { from: 0, to: 3 * D }).after === 0);
ok('a span ending before every day leaves all of it after', near(daysIn(withDays, { from: -D, to: 0 }).after, 1));
const over: Fan = { ...fan, days: [{ day: 0, share: 0.7 }, { day: D, share: 0.7 }] };
ok('the after share never goes negative', daysIn(over, { from: 0, to: 2 * D }).after === 0);

done();
