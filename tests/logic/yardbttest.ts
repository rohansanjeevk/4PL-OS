// Yard twin against recorded days (#252): a worked day where the twin matches the gate exactly, a day where it
// does not, the agreement share with its range, the gap, and the threshold below which there is not enough.
import { ok, done } from './_ok';
import { backtest, BT_MIN_DAYS, type YardSetup } from '../../src/kernel/yard';
import { dayStart, type ApptState, type DockSetup, type DockState } from '../../src/kernel/docks';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';

const MIN = 6e4;
const D = 864e5;
const now = Date.UTC(2026, 11, 17, 12);
// one door, 30-minute slots from 06:00 to 08:00, one free hour (the worked queue of yardtest)
const dock: DockSetup = { site: 'DUS', docks: 1, slotMin: 30, openFrom: 6, openTo: 8, freeH: 1 };
const yard: YardSetup = { site: 'DUS', spots: 10, gates: 1, gateMin: 0, movers: 1, moveMin: 0 };
const rec = { arrive: [0], handle: [60] };
let id = 0;
const appt = (day0: number, slotMin: number, startMin: number, freeH = 1): ApptState => {
  const start = day0 + slotMin * MIN,
    arrivedAt = start,
    startedAt = day0 + startMin * MIN,
    releasedAt = startedAt + 60 * MIN;
  const waitH = (startedAt - arrivedAt) / 36e5;
  return {
    id: 'a' + id++,
    site: 'DUS',
    dock: 1,
    start,
    sid: 's' + id,
    ref: 'S' + id,
    end: start + 30 * MIN,
    status: 'done',
    by: 'u',
    moves: 0,
    willMiss: false,
    arrivedAt,
    startedAt,
    releasedAt,
    waitH,
    detentionH: Math.max(0, (releasedAt - arrivedAt) / 36e5 - freeH),
    onTime: true,
  };
};
const today = dayStart('DUS', now);
// as the twin plays it: on the door at 06:00, 07:00, 08:00, 09:00, so waits of 0, 30, 60 and 90 minutes
const queued = (k: number) => [appt(today - k * D, 360, 360), appt(today - k * D, 390, 420), appt(today - k * D, 420, 480), appt(today - k * D, 450, 540)];
// a day the site did better than the twin: every truck straight onto the door (a second door was borrowed)
const quick = (k: number) => [appt(today - k * D, 360, 360), appt(today - k * D, 390, 390), appt(today - k * D, 420, 420), appt(today - k * D, 450, 450)];
const st = (appts: ApptState[]): DockState => ({ setup: new Map([['DUS', dock]]), appts, hasSample: false });

let b = backtest(st([...queued(1)]), 'DUS', now, yard, rec, 5);
ok('a recorded day is replayed with its own slots', b.days.length === 1 && b.days[0].trucks === 4 && b.days[0].day0 === today - D);
ok(
  'worked day: measured and simulated waiting are both 45 minutes, so the gap is nil and the day agrees',
  b.days[0].measuredWaitMin === 45 && b.days[0].simWaitMin.mid === 45 && b.days[0].waitGapMin === 0 && b.days[0].waitInside,
  JSON.stringify(b.days[0]),
);
ok('worked day: detention 3 hours both ways', b.days[0].measuredDetentionH === 3 && b.days[0].simDetentionH.mid === 3 && b.days[0].detentionInside);
ok('one day is not enough to judge', !b.enough && BT_MIN_DAYS === 5);

b = backtest(st([...queued(1), ...queued(2), ...queued(3), ...queued(4), ...quick(5)]), 'DUS', now, yard, rec, 5);
const q = b.days.find((d) => d.day0 === today - 5 * D)!;
ok('a day the site beat the twin shows the twin 45 minutes high, outside its range', q.measuredWaitMin === 0 && q.waitGapMin === 45 && !q.waitInside && q.detentionGapH === 3 && !q.detentionInside);
ok('five days are enough, newest first', b.enough && b.days.length === 5 && b.days[0].day0 > b.days[4].day0);
ok('the agreement share is 4 of 5 with its range', b.waitAgree.k === 4 && b.waitAgree.n === 5 && b.waitAgree.value === 0.8 && b.waitAgree.lo < 0.8 && b.waitAgree.hi > 0.8 && b.waitAgree.hi <= 1);
ok('the gap is the middle daily gap with its range across days', b.waitGapMin!.mid === 0 && b.waitGapMin!.lo === 0 && b.waitGapMin!.hi === 45);

// what does not count
const partial = queued(6).map((a, i) => (i < 2 ? { ...a, releasedAt: undefined } : a));
const thin = queued(7).slice(0, 2);
const old = queued(40);
const other = queued(8).map((a) => ({ ...a, site: 'BHW' }));
b = backtest(st([...partial, ...thin, ...old, ...other]), 'DUS', now, yard, rec, 5);
ok(
  'trucks without all three gate times, days under 3 trucks, days over 30 back and other sites are left out',
  b.days.length === 0 && b.waitAgree.value === null && b.waitGapMin === null && !b.enough,
  JSON.stringify(b.days.map((d) => d.trucks)),
);
ok('a site with no docks set up has nothing to replay', backtest({ ...st(queued(1)), setup: new Map() }, 'DUS', now, yard, rec, 5).days.length === 0);
ok('the comparison is defined once and keeps simulated and measured apart', /never added together/.test(OTHER_DEFINITIONS.yardBacktest.definition));

done();
