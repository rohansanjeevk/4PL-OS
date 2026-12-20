// A site's warehouse pace from its own scans (#465): the median gap between one person's consecutive scans on a
// step, with its range and case count, breaks over the set gap ignored, too few cases leaving the pace in use,
// and adoption putting the measured median into the setup the twin runs.
import { ok, done } from './_ok';
import { PACE_GAP_MIN, PACE_MIN_CASES, STEPS, TYPICAL_PACE, adoptMeasuredPace, okSetup, runOnce, sitePace, type Step, type WhSetup } from '../../src/kernel/whtwin';

let n = 0;
const scan = (site: string, step: Step, actor: string, atMin: number, extra: object = {}) =>
  ({ id: 's' + n++, aggregateId: '_wh', shipmentId: '_wh', occurredAt: atMin * 60000, recordedAt: atMin * 60000, source: 'manual', actor, type: 'WH_SCAN', site, step, at: atMin * 60000, ...extra }) as any;
/** Scans by one person whose gaps are `gaps` minutes, starting at minute `from`. */
const series = (site: string, step: Step, actor: string, gaps: number[], from = 0) => {
  const out = [scan(site, step, actor, from)];
  let t = from;
  for (const g of gaps) out.push(scan(site, step, actor, (t += g)));
  return out;
};
const setup = (): WhSetup => ({ site: 'BHW', layout: { docks: 2, staging: 100, aisles: 2, bays: 5, aisleM: 4, bayM: 2 }, pace: { ...TYPICAL_PACE }, paceOwn: false, shifts: [{ label: 'Day', from: 6, to: 14, people: { receive: 1, putaway: 1, pick: 1, pack: 1, load: 1 } }] });

// ---- the median, its range and the case count ----
// 20 gaps: ten of 1 minute and ten of 3, so the median gap is 1 or 3 by the middle rank and the range spans both
const pick = series('BHW', 'pick', 'asha', [...Array(10).fill(1), ...Array(10).fill(3)]);
const p1 = sitePace(pick, 'BHW');
ok('a step with enough scans shows its own pace with range and cases', p1.pick.enough && p1.pick.cases === 20 && p1.pick.scans === 21 && p1.pick.people === 1 && p1.pick.lo === 1 && p1.pick.hi === 3 && (p1.pick.median === 1 || p1.pick.median === 3), JSON.stringify(p1.pick));
ok('steps with no scans have no measured pace', STEPS.filter((s) => s !== 'pick').every((s) => p1[s].cases === 0 && p1[s].median == null && !p1[s].enough));
// gaps of 2 minutes throughout: the median is exactly 2
const even = sitePace(series('BHW', 'pack', 'asha', Array(25).fill(2)), 'BHW');
ok('the median gap is the pace per unit', even.pack.median === 2 && even.pack.lo === 2 && even.pack.hi === 2 && even.pack.cases === 25);

// ---- the gap rule, and whose scans count ----
// a 45-minute break and a gap of exactly the limit: the break is ignored, the limit itself counts
const withBreak = sitePace(series('BHW', 'receive', 'asha', [...Array(19).fill(2), PACE_GAP_MIN, 45, 2]), 'BHW');
ok('a break over the set gap is ignored, a gap at the limit counts', withBreak.receive.cases === 21 && withBreak.receive.median === 2 && withBreak.receive.hi === 2, JSON.stringify(withBreak.receive));
// two people interleaved on the same step: gaps are within a person, never across people
const two = sitePace([...series('BHW', 'load', 'asha', Array(10).fill(4)), ...series('BHW', 'load', 'bala', Array(10).fill(4), 1)], 'BHW');
ok('gaps are between one person’s consecutive scans, pooled over people', two.load.cases === 20 && two.load.median === 4 && two.load.people === 2 && two.load.enough);
// another site, another step, a sample scan, the simulator and a repeated timestamp count for nothing here
const noise = sitePace(
  [
    ...series('GGN', 'pick', 'asha', Array(30).fill(1)),
    ...series('BHW', 'pack', 'asha', Array(30).fill(1)),
    ...series('BHW', 'pick', 'asha', Array(30).fill(1)).map((e) => ({ ...e, sample: true })),
    ...series('BHW', 'pick', 'sim', Array(30).fill(1)),
    scan('BHW', 'pick', 'asha', 500),
    scan('BHW', 'pick', 'asha', 500),
  ],
  'BHW',
);
ok('other sites, other steps, sample and simulator scans do not count', noise.pick.cases === 0 && noise.pick.scans === 2 && noise.pack.cases === 30);

// ---- below the minimum, and adoption ----
const thin = sitePace(series('BHW', 'pick', 'asha', Array(PACE_MIN_CASES - 1).fill(1)), 'BHW');
ok('below the minimum there is no pace to adopt', !thin.pick.enough && thin.pick.cases === PACE_MIN_CASES - 1);
const keptThin = adoptMeasuredPace(setup(), thin);
ok('below the minimum the typical pace stays', keptThin.adopted.length === 0 && keptThin.setup.pace.pick === TYPICAL_PACE.pick && !keptThin.setup.paceOwn);
// pick measured at 1 minute, pack at 25: both adopt, the rest keep typical, and the setup stays valid
const measured = sitePace([...series('BHW', 'pick', 'asha', Array(24).fill(1)), ...series('BHW', 'pack', 'bala', Array(24).fill(25))], 'BHW');
const adopted = adoptMeasuredPace(setup(), measured);
ok('adoption takes the measured median per step and leaves the rest typical', adopted.adopted.join() === 'pick,pack' && adopted.setup.pace.pick === 1 && adopted.setup.pace.pack === 25 && adopted.setup.pace.receive === TYPICAL_PACE.receive && adopted.setup.paceOwn && okSetup(adopted.setup));
// a median faster than a setup may hold is not adopted
const tooFast = adoptMeasuredPace(setup(), sitePace(series('BHW', 'pick', 'asha', Array(24).fill(0.01)), 'BHW'));
ok('a measured median outside the pace a setup may hold is kept out', tooFast.adopted.length === 0 && tooFast.setup.pace.pick === TYPICAL_PACE.pick);
// the twin runs the adopted pace: one order cut off 30 minutes after release is packed in time at the typical
// pack pace and not at the adopted 25 minutes an order
const day = { orders: [{ at: 6 * 60, lines: 6, pallets: 1, cutoff: 6 * 60 + 30 }], trucks: [], fastShare: 0.8, basis: 'typical volumes' as const };
ok('the twin uses the adopted pace once adopted', runOnce(setup(), day, {}, 1).ordersOnTime === 1 && runOnce(adopted.setup, day, {}, 1).ordersOnTime === 0);
done();
