// Yard and gate twin (#177): a worked queue at one door checked minute by minute, a full yard backing trucks up
// at the gate, yard moves, each what-if, the peak day, and arrival spread and handling from recorded gate times.
import { ok, done } from './_ok';
import {
  runOnce,
  simulate,
  grid,
  applyWhatIf,
  fromRecords,
  peakTrucks,
  projectYard,
  okYard,
  typicalYard,
  slotMinutes,
  MIN_RECORDS,
  TYPICAL_ARRIVE,
  TYPICAL_HANDLE,
  type YardInputs,
  type YardSetup,
} from '../../src/kernel/yard';
import type { DockSetup, DockState, ApptState } from '../../src/kernel/docks';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';

const MIN = 6e4;
const D = 864e5;
// the worked example: one door, 30-minute slots from 06:00 to 08:00, an hour on the door, one hour free
const dock: DockSetup = {
  site: 'BHW',
  docks: 1,
  slotMin: 30,
  openFrom: 6,
  openTo: 8,
  freeH: 1,
};
const yard = (over: Partial<YardSetup> = {}): YardSetup => ({
  site: 'BHW',
  spots: 10,
  gates: 1,
  gateMin: 0,
  movers: 1,
  moveMin: 0,
  ...over,
});
const X = (over: Partial<YardInputs> = {}): YardInputs => ({
  dock,
  yard: yard(),
  arrive: [0],
  handle: [60],
  trucks: 4,
  ...over,
});

ok('the slot grid runs from opening to closing', JSON.stringify(slotMinutes(dock)) === '[360,390,420,450]');
ok('trucks are spread evenly over the slots, one per door and slot', JSON.stringify(grid(dock, 4).slots) === '[360,390,420,450]' && JSON.stringify(grid(dock, 2).slots) === '[360,420]' && grid(dock, 6).unbooked === 2);

// trucks at 06:00, 06:30, 07:00, 07:30 on one door for 60 minutes each: on the door at 06:00, 07:00, 08:00, 09:00
let r = runOnce(X(), {}, 1);
ok(
  'worked queue: each truck waits for the one before',
  JSON.stringify(r.trucks.map((t) => t.waitMin)) === '[0,30,60,90]' && JSON.stringify(r.trucks.map((t) => t.doorStart)) === '[360,420,480,540]',
  JSON.stringify(r.trucks),
);
ok('worked queue: the mean wait is 45 minutes', r.waitMin === 45);
ok('worked queue: detention is time on site beyond the free hour, 0 + 0.5 + 1 + 1.5 hours', r.detentionH === 3 && r.detained === 3);
ok('worked queue: the door is busy all of the receiving hours', r.doorUse === 1);
ok('worked queue: the last truck leaves two hours after closing', r.afterCloseMin === 120);
ok('with room in the yard nobody queues at the gate', r.gateQueuePeak === 0 && r.gateWaitMin === 0 && r.yardPeak === 2);

// no yard spots: trucks wait outside the gate instead, and still reach the door in the same order
r = runOnce(X({ yard: yard({ spots: 0 }) }), {}, 1);
ok('a full yard backs trucks up at the gate', r.gateQueuePeak === 2 && r.gateWaitMin === 45 && r.yardPeak === 0 && JSON.stringify(r.trucks.map((t) => t.waitMin)) === '[0,30,60,90]', JSON.stringify(r));

// check-in takes 5 minutes: every truck waits 5 more
r = runOnce(X({ yard: yard({ gateMin: 5 }) }), {}, 1);
ok('checking in adds its minutes to each wait', JSON.stringify(r.trucks.map((t) => t.waitMin)) === '[5,35,65,95]', JSON.stringify(r.trucks.map((t) => t.waitMin)));
// a yard move takes 10 minutes, and the door stands idle while it happens
r = runOnce(X({ yard: yard({ moveMin: 10 }) }), {}, 1);
ok('a yard move holds the door while the truck is brought over', JSON.stringify(r.trucks.map((t) => t.waitMin)) === '[0,40,80,120]', JSON.stringify(r.trucks.map((t) => t.waitMin)));
// trucks early for the opening wait for it
r = runOnce(X({ arrive: [-30] }), {}, 1);
ok('a truck early for the opening waits for it', r.trucks[0].arr === 330 && r.trucks[0].doorStart === 360 && r.trucks[0].waitMin === 30);

// ---- what-ifs ----
r = runOnce(X(), { doors: 1 }, 1);
ok('another door: nobody waits in the worked example, and 210 of 240 door minutes are used', r.waitMin === 0 && r.detentionH === 0 && r.doorUse === 0.875, JSON.stringify(r.trucks));
r = runOnce(X(), { hours: 2 }, 1);
ok('two more receiving hours spread the trucks out, and nobody waits', JSON.stringify(r.trucks.map((t) => t.slot)) === '[360,420,480,540]' && r.waitMin === 0);
ok('longer hours past midnight open earlier instead', applyWhatIf({ ...dock, openTo: 23 }, { hours: 3 }).openTo === 24 && applyWhatIf({ ...dock, openTo: 23 }, { hours: 3 }).openFrom === 4);
r = runOnce(X(), { slotMin: 60 }, 1);
ok('60-minute slots: two of the four trucks cannot be booked', r.booked === 2 && r.unbooked === 2 && r.waitMin === 0);
r = runOnce(X({ arrive: [40] }), { window: 0.5 }, 1);
ok('a tighter window halves each truck’s offset from its slot', r.trucks[0].arr === 380);

// ---- many runs on a peak day with typical spread ----
const peakDock: DockSetup = {
  site: 'BHW',
  docks: 3,
  slotMin: 60,
  openFrom: 6,
  openTo: 22,
  freeH: 2,
};
const peak: YardInputs = {
  dock: peakDock,
  yard: typicalYard('BHW', 3),
  arrive: TYPICAL_ARRIVE,
  handle: TYPICAL_HANDLE,
  trucks: peakTrucks(peakDock, { busiest: 0 }).trucks,
};
const a = simulate(peak),
  b = simulate(peak);
ok('the peak day with nothing recorded books 9 in 10 slots', peak.trucks === 43 && a.booked === 43 && a.unbooked === 0);
ok('runs are repeatable', JSON.stringify(a) === JSON.stringify(b));
ok('each figure has its range', [a.waitMin, a.detentionH, a.gateQueuePeak, a.doorUse].every((x) => x.lo <= x.mid && x.mid <= x.hi) && a.runs === 30);
ok('trucks wait on a peak day', a.waitMin.mid > 0 && a.doorUse.mid > 0.5 && a.doorUse.hi <= 1, JSON.stringify(a.waitMin));
const more = simulate(peak, { doors: 1 });
ok('another door cuts waiting and detention', more.waitMin.mid < a.waitMin.mid && more.detentionH.mid <= a.detentionH.mid && more.dock.docks === 4);
const tight = simulate(peak, { window: 0.5 });
ok('a tighter window changes the result', JSON.stringify(tight.waitMin) !== JSON.stringify(a.waitMin));
const small = simulate({ ...peak, yard: { ...peak.yard, spots: 0 } });
ok('a yard with no spots queues trucks at the gate', small.gateQueuePeak.mid > a.gateQueuePeak.mid);

// ---- the site's own records ----
const now = Date.UTC(2026, 11, 17, 6);
const appt = (i: number, over: Partial<ApptState> = {}): ApptState => {
  const start = now - (1 + (i % 10)) * D + 2 * 36e5;
  return {
    id: 'a' + i,
    site: 'BHW',
    dock: 1,
    start,
    sid: 's' + i,
    ref: 'S' + i,
    end: start + 36e5,
    status: 'done',
    by: 'u',
    moves: 0,
    willMiss: false,
    arrivedAt: start + 10 * MIN,
    startedAt: start + 20 * MIN,
    releasedAt: start + 70 * MIN,
    ...over,
  };
};
const st = (n: number): DockState => ({
  setup: new Map([['BHW', peakDock]]),
  appts: Array.from({ length: n }, (_, i) => appt(i)),
  hasSample: false,
});
let rec = fromRecords(st(MIN_RECORDS), 'BHW', now);
ok('30 recorded gate times give the site’s own spread and handling', rec.arriveOwn && rec.handleOwn && rec.arrive.every((x) => x === 10) && rec.handle.every((x) => x === 50) && rec.nArrive === 30);
ok('the busiest recent day sets the peak, plus a quarter', rec.busiest === 3 && peakTrucks(peakDock, rec).trucks === 4 && peakTrucks(peakDock, rec).basis === 'busiest day');
rec = fromRecords(st(MIN_RECORDS - 1), 'BHW', now);
ok('under 30 recorded, typical figures are used and said', !rec.arriveOwn && !rec.handleOwn && rec.arrive === TYPICAL_ARRIVE && rec.handle === TYPICAL_HANDLE && rec.nArrive === 29);
rec = fromRecords(
  {
    ...st(40),
    appts: [...st(40).appts.map((x) => ({ ...x, startedAt: undefined }))],
  },
  'BHW',
  now,
);
ok('arrivals and handling are judged apart', rec.arriveOwn && !rec.handleOwn);
ok('another site’s records are not used', fromRecords(st(40), 'DUS', now).nArrive === 0);

// ---- the yard setup in the log ----
let t = 1;
const E = (x: any) =>
  ({
    id: 'e' + t,
    aggregateId: '_yard',
    shipmentId: '_yard',
    occurredAt: t,
    recordedAt: t++,
    source: 'manual',
    actor: 'u',
    ...x,
  }) as any;
const ys = projectYard([E({ type: 'YARD_SETUP_SET', setup: yard({ spots: 4 }) }), E({ type: 'YARD_SETUP_SET', setup: yard({ spots: 6 }) }), E({ type: 'YARD_SETUP_SET', setup: yard({ gates: 0 }) })]);
ok('the latest valid yard setup for a site is kept', ys.get('BHW')?.spots === 6 && ys.get('BHW')?.by === 'u');
ok('a yard move needs a mover', !okYard(yard({ movers: 0, moveMin: 5 })) && okYard(yard({ movers: 0, moveMin: 0 })));
ok('the twin is defined once and says it is simulated', /Simulated, never measured/.test(OTHER_DEFINITIONS.yardTwin.definition));

done();
