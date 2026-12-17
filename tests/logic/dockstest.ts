// Dock appointments (#129): slots on a site's own clock, bookings refused in code when they clash, gate
// times giving waiting and detention, appointments that no longer fit the ETA, proposals, and the day view.
import { ok, done } from './_ok';
import { projectDocks, bookErrors, freeSlot, proposals, siteStats, dayView, slotsOf, dayStart, tzOffset, okSetup, sampleDocks, isClientSite, LATE_GRACE_MIN, type DockSetup } from '../../src/kernel/docks';
import { allows } from '../../src/kernel/roles';

const H = 36e5;
const MIN = 6e4;
const D = 864e5;
const IST = 5.5 * H;
const now = Date.UTC(2026, 11, 17, 6, 30); // 12:00 in India
let t = 1;
const E = (x: any) => ({ id: 'e' + t, aggregateId: '_dock', shipmentId: '_dock', occurredAt: t, recordedAt: t++, source: 'manual', actor: 'u', ...x }) as any;
const setup = (site = 'BHW', over: Partial<DockSetup> = {}): DockSetup => ({ site, docks: 2, slotMin: 60, openFrom: 6, openTo: 22, freeH: 2, ...over });
const ship = (id: string, dest: string, etaH: number, opts: any = {}): any => ({ id, plan: { ref: id.toUpperCase(), clientId: 'KES', destination: dest }, createdAt: now - 5 * D, plannedEta: now + etaH * H, predictedEta: now + etaH * H, lastEventAt: now, modes: ['road'], legs: [], events: [], ...opts });
const ships = (...s: any[]) => new Map(s.map((x) => [x.id, x]));
const day0 = dayStart('BHW', now);
const slot = (h: number, d = 0) => day0 + d * D + h * H; // hour of the site's day
const S = E({ type: 'DOCK_SETUP_SET', sites: [setup(), setup('DUS', { docks: 1 })] });
const B = (id: string, dock: number, start: number, sid: string, site = 'BHW') => E({ type: 'DOCK_BOOKED', appts: [{ id, site, dock, start, sid }] });

// ---- the site's clock and its slots ----
ok("a site's day starts at its own midnight", tzOffset(now, 'Asia/Kolkata') === IST && day0 === Date.UTC(2026, 11, 17) - IST && dayStart('BHW', day0 - 1) === day0 - D);
ok('slots run from opening to closing on the slot length', slotsOf(setup(), day0).length === 16 && slotsOf(setup(), day0)[0] === slot(6) && slotsOf(setup('BHW', { slotMin: 30 }), day0).length === 32 && slotsOf(setup('BHW', { slotMin: 120, openTo: 21 }), day0).length === 7);
ok('a setup that makes no sense is refused', !okSetup(setup('BHW', { docks: 0 })) && !okSetup(setup('BHW', { slotMin: 45 })) && !okSetup(setup('BHW', { openFrom: 20, openTo: 20 })) && okSetup(setup()));

// ---- booking ----
let st = projectDocks([S, B('a1', 1, slot(14), 's1')], ships(ship('s1', 'BHW', 2)), now);
ok('an appointment holds a dock and a slot', st.appts.length === 1 && st.appts[0].status === 'booked' && st.appts[0].end === slot(15) && st.appts[0].ref === 'S1' && st.appts[0].by === 'u');
ok('the same dock and slot cannot be booked twice', bookErrors(st, { site: 'BHW', dock: 1, start: slot(14), sid: 's2' }).length === 1 && bookErrors(st, { site: 'BHW', dock: 2, start: slot(14), sid: 's2' }).length === 0);
ok('a dock the site does not have, a time off the grid and a time outside receiving hours are refused', bookErrors(st, { site: 'BHW', dock: 3, start: slot(14), sid: 's2' }).length === 1 && bookErrors(st, { site: 'BHW', dock: 2, start: slot(14) + 20 * MIN, sid: 's2' }).length === 1 && bookErrors(st, { site: 'BHW', dock: 2, start: slot(23), sid: 's2' }).length === 1);
ok('a shipment has one live appointment, and a site with no setup takes none', bookErrors(st, { site: 'BHW', dock: 2, start: slot(16), sid: 's1' }).length === 1 && bookErrors(st, { site: 'GGN', dock: 1, start: slot(14), sid: 's2' })[0] === 'This site has no docks set up.');
ok('a clashing booking in the log is ignored, not stored', projectDocks([S, B('a1', 1, slot(14), 's1'), B('a2', 1, slot(14), 's2'), B('a1', 2, slot(15), 's3')], ships(), now).appts.length === 1);
ok('booking and moving are open to contributors, not viewers', allows('contributor', 'DOCK_BOOKED') && allows('contributor', 'DOCK_MOVED') && !allows('viewer', 'DOCK_BOOKED'));

// ---- the first free slot ----
ok('the first free slot is at or after the time asked, on the lowest free dock', JSON.stringify(freeSlot(st, 'BHW', slot(13) + 10 * MIN)) === JSON.stringify({ dock: 2, start: slot(14) }) && freeSlot(st, 'BHW', slot(15))!.dock === 1);
ok('after closing it is the first slot of the next day', freeSlot(st, 'BHW', slot(21) + 1)!.start === slot(6, 1));
const full = projectDocks([S, B('d1', 1, slot(14), 'x1', 'DUS')], ships(), now);
ok('a taken slot at a one-dock site pushes to the next slot', freeSlot(full, 'DUS', dayStart('DUS', now) + 0) !== null && freeSlot(full, 'DUS', slot(14), undefined, new Set())!.start !== slot(14));

// ---- moving and cancelling ----
const M = (apptId: string, dock: number, start: number, reason = 'Expected later') => E({ type: 'DOCK_MOVED', apptId, dock, start, reason });
st = projectDocks([S, B('a1', 1, slot(14), 's1'), B('a2', 2, slot(16), 's2'), M('a1', 2, slot(16)), M('a1', 1, slot(17)), M('a2', 1, slot(18), ' ')], ships(), now);
const a1 = st.appts.find((a) => a.id === 'a1')!;
ok('a move onto a taken slot is refused; a clean move is kept with its reason', a1.dock === 1 && a1.start === slot(17) && a1.moves === 1 && a1.lastReason === 'Expected later');
ok('a move with no reason is refused', st.appts.find((a) => a.id === 'a2')!.start === slot(16));
st = projectDocks([S, B('a1', 1, slot(14), 's1'), E({ type: 'DOCK_CANCELLED', apptId: 'a1', reason: 'Order cancelled' }), B('a3', 1, slot(14), 's3')], ships(), now);
ok('a cancelled appointment frees its slot', st.appts.find((a) => a.id === 'a1')!.status === 'cancelled' && st.appts.find((a) => a.id === 'a3')!.status === 'booked');

// ---- the gate: waiting, on time, detention ----
const G = (apptId: string, arrivedAt?: number, startedAt?: number, releasedAt?: number) => E({ type: 'DOCK_GATE', rows: [{ apptId, arrivedAt, startedAt, releasedAt }] });
const past = [
  S,
  B('p1', 1, slot(8), 'q1'), G('p1', slot(8) - 10 * MIN), G('p1', undefined, slot(8) + 5 * MIN), G('p1', undefined, undefined, slot(9)),
  B('p2', 2, slot(8), 'q2'), G('p2', slot(8) + 30 * MIN, slot(8) + 90 * MIN, slot(8) + 150 * MIN),
  B('p3', 1, slot(9), 'q3'), G('p3', slot(9) + 31 * MIN, slot(9) + 61 * MIN, slot(9) + 31 * MIN + 5 * H),
  B('p4', 2, slot(10), 'q4'), G('p4', slot(10)), 
  B('p5', 1, slot(6), 'q5'),
];
st = projectDocks(past, ships(), now);
const p = (id: string) => st.appts.find((a) => a.id === id)!;
ok('gate times move an appointment from booked to arrived, on the dock and done', p('p1').status === 'done' && p('p4').status === 'arrived' && projectDocks([...past, G('p4', undefined, slot(10) + 5 * MIN)], ships(), now).appts.find((a) => a.id === 'p4')!.status === 'on dock');
ok('waiting is the start on the dock less the arrival at the gate', p('p1').waitH === 0.25 && p('p2').waitH === 1 && p('p4').waitH === undefined);
ok(`on time for the slot is at the gate within ${LATE_GRACE_MIN} minutes of its start`, p('p1').onTime === true && p('p2').onTime === true && p('p3').onTime === false);
ok("detention is time on site beyond the site's free time", p('p1').detentionH === 0 && p('p2').detentionH === 0 && p('p3').detentionH === 3);
ok('a slot that ended two hours ago with no arrival is missed, and frees its slot', p('p5').status === 'missed' && bookErrors(st, { site: 'BHW', dock: 1, start: slot(6), sid: 'q9' }).length === 0);
const stats = siteStats(st, 'BHW', now - D, now + D);
ok('a site is measured on the trucks that came', stats.handled === 4 && stats.onTime.k === 3 && stats.onTime.value === 0.75 && stats.onTime.lo < 0.75 && stats.onTime.hi > 0.75 && stats.missed === 1);
ok('the median wait has its range, and detention is summed in hours', stats.wait!.n === 3 && stats.wait!.value === 0.5 && stats.wait!.lo === 0.25 && stats.wait!.hi === 1 && stats.detained === 1 && stats.detentionH === 3);
ok('a site with no trucks shows no rate and no wait', siteStats(st, 'DUS', now - D, now + D).onTime.value === null && siteStats(st, 'DUS', now - D, now + D).wait === null);

// ---- when the ETA moves ----
const late = ship('s1', 'BHW', 5); // expected 17:00, booked for 14:00
const fine = ship('s2', 'BHW', 3.4); // expected 15:24, booked 15:00: within the grace
st = projectDocks([S, B('a1', 1, slot(14), 's1'), B('a2', 2, slot(15), 's2')], ships(late, fine), now);
ok('an appointment whose truck is now expected well after its slot will be missed', st.appts.find((a) => a.id === 'a1')!.willMiss && st.appts.find((a) => a.id === 'a1')!.eta === now + 5 * H && !st.appts.find((a) => a.id === 'a2')!.willMiss);
let pr = proposals(st, [late, fine, ship('s3', 'BHW', 1), ship('s4', 'DUS', 30), ship('s5', 'GGN', 4), ship('s6', 'BHW', -2, { actualDelivery: now - H })], now);
const mv = pr.find((x) => x.kind === 'move')!;
ok('the proposal is the first free slot at or after the new arrival', pr.filter((x) => x.kind === 'move').length === 1 && mv.apptId === 'a1' && mv.start === slot(17) && mv.dock === 1 && mv.from!.start === slot(14) && !mv.clientSite);
const bk = pr.filter((x) => x.kind === 'book');
ok('an open shipment into a site with docks and no appointment gets a slot proposed; delivered ones and sites without docks do not', bk.map((x) => x.sid).join() === 's3,s4' && bk[0].start === slot(13) && bk[0].eta === now + H);
ok("a client's own site is marked, so a move there is approved on its own", isClientSite('DUS') && !isClientSite('BHW') && bk[1].clientSite);
const two = proposals(projectDocks([S], ships(), now), [ship('s7', 'DUS', 2), ship('s8', 'DUS', 2.2)], now);
ok('two proposals never take the same slot', two.length === 2 && two[0].start !== two[1].start);
ok('with nothing to do there are no proposals', proposals(projectDocks([S, B('a2', 2, slot(15), 's2')], ships(fine), now), [fine], now).length === 0);

// ---- the day view ----
const v = dayView(st, 'BHW', now)!;
ok('a day shows docks down and slots across, with what is free', v.rows.length === 2 && v.slots.length === 16 && v.total === 32 && v.free === 30 && v.rows[0].cells[8]!.id === 'a1' && v.rows[1].cells[9]!.id === 'a2');
ok('another day is empty, and a site with no setup has no view', dayView(st, 'BHW', now + D)!.free === 32 && dayView(st, 'GGN', now) === null);

// ---- sample records ----
const pool = [ship('d1', 'BHW', -30, { actualDelivery: now - 30 * H }), ship('d2', 'BHW', -50, { actualDelivery: now - 50 * H }), ship('d3', 'GGN', -20, { actualDelivery: now - 20 * H }), ship('o1', 'BHW', 6), ship('o2', 'GGN', 9), ship('o3', 'DUS', 20), ship('o4', 'DUS', 26), ship('old', 'BHW', -400, { actualDelivery: now - 400 * H })];
const sample = sampleDocks(pool, now);
ok('sample docks say they are sample and set up every site delivered to', sample.length === 3 && sample.every((e: any) => e.sample) && (sample[0] as any).sites.map((s: any) => s.site).join() === 'BHW,DUS,GGN');
ok('the same seed gives the same sample', JSON.stringify(sampleDocks(pool, now)) === JSON.stringify(sample));
const sst = projectDocks(sample.map((e) => E(e)), ships(...pool), now);
ok('projected, recent deliveries have gate times and nothing clashes', sst.hasSample && sst.appts.filter((a) => a.status === 'done').length === 3 && sst.appts.length === (sample[1] as any).appts.length && !sst.appts.some((a) => a.sid === 'old'));
ok('with no shipments there is nothing to sample', sampleDocks([], now).length === 0);
done();
