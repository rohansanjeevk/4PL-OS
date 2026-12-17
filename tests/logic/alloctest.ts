// Volume forecast and carrier allocations (#122): weekly volumes, the forecast and its backtest, space and
// minimums, measured penalties for finished weeks, and the suggested split of unbooked volume.
import { ok, done } from './_ok';
import { weekStart, WEEK, weeklyVolumes, forecastLane, backtest, laneWeek, penaltiesIncurred, projectAllocations, sampleAllocations, laneKeyOf, type Allocation } from '../../src/kernel/allocation';
import { allows } from '../../src/kernel/roles';

const W0 = weekStart(Date.UTC(2026, 11, 14)); // a Monday
ok('a week starts on Monday 00:00 UTC', new Date(W0).getUTCDay() === 1 && weekStart(W0 + 6.9 * 864e5) === W0 && weekStart(W0 + 7 * 864e5) === W0 + WEEK);
const K = laneKeyOf('ocean', 'INNSA', 'NLRTM');
const leg = (party: string, t: number, how: 'act' | 'est' | 'plan' = 'act') => ({ legs: [{ mode: 'ocean', from: 'INNSA', to: 'NLRTM', partyId: party, milestones: [{ plannedAt: how === 'plan' ? t : 0, ...(how === 'act' ? { act: t } : how === 'est' ? { est: t } : {}) }] }] });
// weeks −8..−1: MAEU 4,6,4,6,4,6,4,6 and HLCU 2 each; this week: MAEU 1 booked, HLCU 0
const ships: any[] = [];
for (let i = 1; i <= 8; i++) {
  for (let n = 0; n < (i % 2 ? 6 : 4); n++) ships.push(leg('MAEU', W0 - i * WEEK + n * 3600e3));
  for (let n = 0; n < 2; n++) ships.push(leg('HLCU', W0 - i * WEEK + 864e5));
}
ships.push(leg('MAEU', W0 + 864e5, 'plan'));
ships.push({ legs: [{ mode: 'warehouse', from: 'A', to: 'A', partyId: 'W', milestones: [{ plannedAt: W0 }] }] });
const vols = weeklyVolumes(ships);
ok('legs are counted by lane, week and carrier; warehouse legs are not', vols.size === 1 && vols.get(K)!.get(W0 - WEEK)!.get('MAEU') === 6 && vols.get(K)!.get(W0)!.get('MAEU') === 1);
const f = forecastLane(vols.get(K), W0)!;
ok('the forecast is the mean of the last 8 complete weeks', f.weeks === 8 && f.mean === 7);
ok('its range is the 10th to 90th percentile of those weeks', f.lo === 6 && f.hi === 8);
ok('too little history gives no forecast', forecastLane(vols.get(K), W0 - 6 * WEEK) === null);
const bt = backtest(vols.get(K), W0);
ok('the backtest counts weeks inside the range and the mean miss', bt.weeks === 4 && bt.inside === 4 && bt.meanMiss >= 1 && bt.meanMiss < 1.2, JSON.stringify(bt));

const A = (id: string, partyId: string, perWeek: number, minPerWeek?: number, penaltyInr?: number): Allocation => ({ id, partyId, laneKey: K, perWeek, from: W0 - 8 * WEEK, to: W0 + 8 * WEEK, minPerWeek, penaltyInr });
const allocs = [A('a', 'MAEU', 6, 5, 20000), A('b', 'HLCU', 4, 3, 30000)];
const past = laneWeek(K, W0 - 2 * WEEK, vols, allocs, W0);
ok('a finished week short of its minimum incurs the penalty, measured', past.past && past.carriers.find((c) => c.partyId === 'MAEU')!.short === 1 && past.carriers.find((c) => c.partyId === 'HLCU')!.shortInr === 30000);
const pen = penaltiesIncurred(vols, allocs, W0 - 8 * WEEK, W0);
ok('penalties over finished weeks add up', pen.shipments === 4 + 8 && pen.inr === 4 * 20000 + 8 * 30000, JSON.stringify(pen));
const cur = laneWeek(K, W0, vols, allocs, W0);
ok('a coming week shows booked beside the forecast, not added', cur.booked === 1 && cur.forecast!.mean === 7 && cur.unbooked === 6);
const m = cur.carriers.find((c) => c.partyId === 'MAEU')!,
  h = cur.carriers.find((c) => c.partyId === 'HLCU')!;
ok('the split fills minimums first, dearest penalty first', h.suggested === 3 && m.suggested === 3 && cur.minAtRisk === 1 && cur.minAtRiskInr === 20000, `${h.suggested} ${m.suggested} ${cur.minAtRisk}`);
ok('no carrier is suggested more than the space it holds', cur.carriers.every((c) => c.used + c.suggested <= c.held));
const tight = laneWeek(K, W0, vols, [A('a', 'MAEU', 3)], W0);
ok('forecast above the space held is flagged, and the rest has no space', tight.spaceShort === 4 && tight.unallocated === 4);
ok('with no allocation nothing is flagged as short of space', laneWeek(K, W0, vols, [], W0).spaceShort === 0);

let t = 1;
const E = (x: any) => ({ id: 'e' + t, aggregateId: '_alloc', shipmentId: '_alloc', occurredAt: t, recordedAt: t++, source: 'manual', actor: 'u', ...x }) as any;
const st = projectAllocations([E({ type: 'ALLOCATION_SET', allocation: allocs[0] }), E({ type: 'ALLOCATION_SET', allocation: { ...allocs[1], minPerWeek: 9 } }), E({ type: 'ALLOCATION_SET', allocation: { ...allocs[0], perWeek: 7 } }), E({ type: 'ALLOCATION_SPLIT_AGREED', laneKey: K, week: W0, split: [{ partyId: 'MAEU', shipments: 3 }] })]);
ok('a later allocation replaces the earlier one; a minimum above the space held is refused', st.allocations.length === 1 && st.allocations[0].perWeek === 7);
ok('an agreed split is recorded with who agreed it', st.agreed.get(`${K}|${W0}`)?.by === 'u');
ok('removing an allocation removes it', projectAllocations([E({ type: 'ALLOCATION_SET', allocation: allocs[0] }), E({ type: 'ALLOCATION_REMOVED', allocationId: 'a' })]).allocations.length === 0);
ok('recording what was agreed with a carrier needs admin access', !allows('contributor', 'ALLOCATION_SET') && allows('admin', 'ALLOCATION_SET') && allows('contributor', 'ALLOCATION_SPLIT_AGREED'));
const sa = sampleAllocations(vols, W0);
ok('practice allocations say they are simulated and keep the minimum within the space', sa.length === 2 && sa.every((a) => /simulated/.test(a.note ?? '') && (a.minPerWeek ?? 0) <= a.perWeek));
done();
