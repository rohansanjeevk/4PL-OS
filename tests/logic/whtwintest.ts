// Warehouse twin (#174): distances, the day, the simulation against hand-worked cases, limits (docks,
// staging, shifts), the what-ifs, ranges across runs, sizing from stock records, and setups checked in code.
import { ok, done } from './_ok';
import { distances, pickDistance, sampleDay, sampleSetup, simulate, runOnce, applyWhatIf, scaleDay, okSetup, projectWh, volumeFrom, TYPICAL_PACE, TYPICAL_DAY, STEPS, type WhSetup, type Day } from '../../src/kernel/whtwin';

const zero = { receive: 0, putaway: 0, pick: 0, pack: 0, load: 0 };
const one = { receive: 1, putaway: 1, pick: 1, pack: 1, load: 1 };
const setup = (over: Partial<WhSetup> = {}): WhSetup => ({ site: 'BHW', layout: { docks: 2, staging: 100, aisles: 2, bays: 5, aisleM: 4, bayM: 2 }, pace: { ...TYPICAL_PACE }, paceOwn: false, shifts: [{ label: 'Day', from: 6, to: 14, people: { ...one } }], ...over });
const day = (orders: Day['orders'], trucks: Day['trucks'] = []): Day => ({ orders, trucks, fastShare: 0.8, basis: 'typical volumes' });

// ---- distances ----
const d = distances(setup().layout);
ok('every location has a walking distance from the dock, nearest first', d.length === 10 && d[0] === 5 && d[9] === 4 + 4 + 9 && d.every((x, i) => i === 0 || x >= d[i - 1]));
const l = { docks: 1, staging: 10, aisles: 10, bays: 20, aisleM: 4, bayM: 1.5 };
const rnd = pickDistance(l, false), near = pickDistance(l, true), near50 = pickDistance(l, true, 0.5);
ok('fast movers near the dock shorten the average walk, more so the more picks they take', near < near50 && near50 < rnd);

// ---- a hand-worked case ----
// one order of 6 lines released at 06:00, one person on each step, no variation would be 0.6 min handling per line
// plus walking; picking 6 lines, packing 2.5 min and loading 1 pallet at 2.5 min finishes well inside an hour
const s1 = setup();
const r1 = runOnce(s1, day([{ at: 6 * 60, lines: 6, pallets: 1, cutoff: 8 * 60 }]), {}, 1);
ok('a small order is picked, packed and loaded by its cut-off', r1.ordersDone === 1 && r1.ordersOnTime === 1 && r1.late === 0);
ok('nothing is worked before the shift starts', runOnce(s1, day([{ at: 1 * 60, lines: 6, pallets: 1, cutoff: 6 * 60 }]), {}, 1).ordersOnTime === 0);
ok('an order released after its cut-off cannot be on time, and work outside every shift is never done', runOnce(setup({ shifts: [{ label: 'Day', from: 6, to: 7, people: { ...one } }] }), day([{ at: 6 * 60, lines: 400, pallets: 10, cutoff: 7 * 60 }]), {}, 1).ordersDone === 0);
const noPack = runOnce(setup({ shifts: [{ label: 'Day', from: 6, to: 14, people: { ...one, pack: 0 } }] }), day([{ at: 6 * 60, lines: 6, pallets: 1, cutoff: 8 * 60 }]), {}, 1);
ok('with nobody on a step, work stops there', noPack.ordersDone === 0 && noPack.throughput.pick.reduce((a, b) => a + (b ?? 0), 0) === 6);

// ---- limits ----
const trucks = [{ at: 6 * 60, pallets: 30 }, { at: 6 * 60, pallets: 30 }, { at: 6 * 60, pallets: 30 }];
const oneDock = runOnce(setup({ layout: { ...s1.layout, docks: 1 } }), day([], trucks), {}, 1);
const threeDocks = runOnce(setup({ layout: { ...s1.layout, docks: 3 } }), day([], trucks), {}, 1);
ok('a truck waits at the gate while every dock is taken', oneDock.truckWaitMin > 0 && threeDocks.truckWaitMin === 0);
const tight = runOnce(setup({ layout: { ...s1.layout, staging: 5 }, shifts: [{ label: 'Day', from: 6, to: 14, people: { ...one, receive: 4 } }] }), day([], [{ at: 6 * 60, pallets: 30 }]), {}, 1);
ok('full staging stops unloading, and staging never goes over its space', tight.stagingFullMin > 0 && tight.stagingPeak <= 5);
const blocked = runOnce(setup({ layout: { ...s1.layout, staging: 3 }, shifts: [{ label: 'Day', from: 6, to: 14, people: { ...one, load: 0, pack: 4 } }] }), day(Array.from({ length: 10 }, () => ({ at: 6 * 60, lines: 6, pallets: 1, cutoff: 13 * 60 }))), {}, 1);
ok('packed orders waiting to load fill staging, and packing stops when it is full', blocked.stagingPeak === 3 && blocked.throughput.pack.reduce((a, b) => a + (b ?? 0), 0) === 3);

// ---- many runs and the bottleneck ----
const big = sampleDay(3000, 400, 1);
const s2 = sampleSetup('BHW', 3000, 400, 0);
const base = simulate(s2, big);
ok('results come from 30 runs, each figure with its 10% to 90% range', base.runs === 30 && base.onTime.lo <= base.onTime.mid && base.onTime.mid <= base.onTime.hi && STEPS.every((k) => base.busy[k].lo <= base.busy[k].hi));
ok('the same setup and day give the same results', JSON.stringify(simulate(s2, big)) === JSON.stringify(base));
const short = simulate(setup({ layout: { ...s2.layout }, shifts: s2.shifts.map((x) => ({ ...x, people: { ...x.people, pack: 1 } })) }), big);
ok('a step left short becomes the bottleneck, with the time its queue passes an hour', short.bottleneck.step === 'pack' && short.overHourAt != null && short.onTime.mid < base.onTime.mid);

// ---- what-ifs ----
const more = simulate(setup({ layout: { ...s2.layout }, shifts: s2.shifts.map((x) => ({ ...x, people: { ...x.people, pack: 1 } })) }), big, { more: { pack: 3 } });
ok('more people on the bottleneck brings orders back on time', more.onTime.mid > short.onTime.mid);
const extra = applyWhatIf(s2, { extraShift: true });
ok('another shift is a copy of the first, starting when the last ends', extra.shifts.length === 3 && extra.shifts[2].from === 22 && extra.shifts[2].to === 30 && s2.shifts.length === 2);
ok('fast movers near the dock shorten the walk the run uses', simulate(s2, big, { nearDock: true }).pickDistanceM < base.pickDistanceM);
const heavy = simulate(s2, big, { volume: 1.6 });
ok('more volume means more orders and fewer on time', heavy.orders > base.orders && heavy.onTime.mid < base.onTime.mid);
ok('scaling a day keeps it ordered, and 100% leaves it as it was', scaleDay(big, 1) === big && scaleDay(big, 0.5).orders.length < big.orders.length && scaleDay(big, 1.5).orders.every((o, i, a) => i === 0 || o.at >= a[i - 1].at));

// ---- sizing from stock records ----
const pos = (site: string, sku: string, daily: number, inbound = 0): any => ({ site, sku, daily, inbound: inbound ? [{ at: Date.now() + 864e5, qty: inbound }] : [] });
const v = volumeFrom([pos('BHW', 'a', 6000, 33600), pos('BHW', 'b', 1200), pos('BHW', 'c', 600), pos('BHW', 'd', 120), pos('BHW', 'e', 80), pos('GGN', 'a', 999)], 'BHW');
ok('a day is sized from the site’s own dispatches, inbound and busiest items', v.basis === 'site records' && v.lines === Math.round(8000 / 12) && v.pallets === Math.round(8000 / 48) && Math.abs(v.fastShare - 6000 / 8000) < 1e-9);
const thin = volumeFrom([pos('BHW', 'a', 60), pos('BHW', 'b', 12), pos('BHW', 'c', 6), pos('BHW', 'd', 1), pos('BHW', 'e', 1)], 'BHW');
ok('records too thin to size a day give typical volumes, keeping the site’s mix of busy items', thin.basis === 'typical volumes' && thin.lines === TYPICAL_DAY.lines && Math.abs(thin.fastShare - 60 / 80) < 1e-9);
ok('a site with no records uses typical volumes and says so', volumeFrom([pos('BHW', 'a', 10)], 'BHW').basis === 'typical volumes' && volumeFrom([], 'X').lines === TYPICAL_DAY.lines);

// ---- setups ----
ok('a sample setup is valid and leaves one step short for the twin to find', okSetup(s2) && new Set(STEPS.map((k) => s2.shifts[0].people[k])).size > 1);
ok('a setup that makes no sense is refused', !okSetup(setup({ layout: { ...s1.layout, docks: 0 } })) && !okSetup(setup({ shifts: [{ label: 'x', from: 6, to: 20, people: one }] })) && !okSetup(setup({ pace: { ...TYPICAL_PACE, pick: 0 } })) && !okSetup(setup({ shifts: [] })) && okSetup(setup({ shifts: [{ label: 'Night', from: 22, to: 30, people: zero }] })));
let t = 1;
const E = (x: any) => ({ id: 'e' + t, aggregateId: '_wh', shipmentId: '_wh', occurredAt: t, recordedAt: t++, source: 'manual', actor: 'u', ...x }) as any;
const proj = projectWh([E({ type: 'WH_SETUP_SET', setup: s2, sample: true }), E({ type: 'WH_SETUP_SET', setup: { ...s2, layout: { ...s2.layout, docks: -1 } } }), E({ type: 'WH_SETUP_SET', setup: { ...s2, layout: { ...s2.layout, docks: 9 } } })]);
ok('the latest valid setup for a site holds, and a sample one is marked', proj.setups.get('BHW')!.layout.docks === 9 && proj.setups.get('BHW')!.by === 'u' && proj.hasSample);
done();
