// Claims desk: limits by mode, clocks from delivery of the leg, the claim's life from opening to settlement,
// evidence from the event log, and recovered amounts counted in gross margin.
import { ok, done } from './_ok';
import { clockOf, evidenceFor, limitsFor, projectClaims, recoveredByShipment, shortages, type Claim } from '../../src/kernel/claims';
import { MEASURE, buildRows } from '../../src/kernel/metrics';
import { project } from '../../src/kernel/projector';
import type { KernelEvent, ShipmentPlan } from '../../src/kernel/types';

const D = 864e5, H = 36e5, now = Date.UTC(2026, 11, 15, 10);
ok('air: 14 days for damage, 21 for delay, 2 years to sue', limitsFor('air', 'damage', true).noticeDays === 14 && limitsFor('air', 'delay', true).noticeDays === 21 && limitsFor('air', 'damage', true).barDays === 730);
ok('sea: 3 days notice, 1 year', limitsFor('ocean', 'shortage', true).noticeDays === 3 && limitsFor('ocean', 'shortage', true).barDays === 365);
ok('international road: 7 days, 21 for delay, 1 year', limitsFor('road', 'damage', true).noticeDays === 7 && limitsFor('road', 'delay', true).noticeDays === 21);
const domestic = limitsFor('road', 'damage', false, 'IN');
ok('Indian road damage uses rule 12(6) and section 16, with filing reminder explicitly an assumption', domestic.noticeDays === 0 && domestic.bookingNoticeDays === 180 && domestic.assumed && domestic.source.includes('6 days') && domestic.source.includes('section 16'));
ok('delay has no confirmed specific notice limit', limitsFor('road', 'delay', false, 'IN').noticeDays === 7 && limitsFor('road', 'delay', false, 'IN').source.includes('no separate'));
ok('unknown or non-Indian domestic road retains fallback', !limitsFor('road', 'damage', false).indianRoad && !limitsFor('road', 'damage', false, 'US').indianRoad);

const t0 = now - 10 * D;
const plan: ShipmentPlan = { ref: 'T-9', clientId: 'KES', origin: 'BHW', destination: 'GGN', incoterm: 'DAP', refs: {}, weightKg: 1000, pieces: 2,
  lines: [{ sku: 'A', description: 'Fridges', qty: 40, needBy: t0 + 3 * D, po: 'P1' }],
  legs: [{ seq: 1, mode: 'road', partyId: 'DLV', from: 'BHW', to: 'GGN', details: {}, milestones: [{ code: 'PICKED_UP', plannedAt: t0, locationId: 'BHW' }, { code: 'DELIVERED', plannedAt: t0 + D, locationId: 'GGN' }] }] };
const base = (agg: string) => ({ aggregateId: agg, shipmentId: 'X', source: 'manual' as const, actor: 'u1' });
const delivered = t0 + D + 30 * H;
const evs: KernelEvent[] = [
  { ...base('X'), id: 'c', type: 'SHIPMENT_CREATED', plan, occurredAt: t0 - D, recordedAt: t0 - D },
  { ...base('X'), id: 'p', type: 'MILESTONE', classifier: 'ACT', code: 'PICKED_UP', legSeq: 1, at: t0, locationId: 'BHW', occurredAt: t0, recordedAt: t0 },
  { ...base('X'), id: 'x', type: 'DISRUPTION', kind: 'BREAKDOWN', legSeq: 1, hours: 30, note: 'Truck broke down near Vadodara', occurredAt: t0 + 10 * H, recordedAt: t0 + 10 * H },
  { ...base('X'), id: 'd', type: 'MILESTONE', classifier: 'ACT', code: 'DELIVERED', legSeq: 1, at: delivered, locationId: 'GGN', occurredAt: delivered, recordedAt: delivered, pod: true },
  { ...base('X'), id: 'r', type: 'LINES_RECEIVED', lines: [{ sku: 'A', po: 'P1', qty: 36 }], occurredAt: delivered + 2 * H, recordedAt: delivered + 2 * H },
];
const ships = project(evs, now);
const s = ships.get('X')!;
ok('a short count is found for a shortage claim', shortages(s).length === 1 && shortages(s)[0].short === 4);
const ev = evidenceFor(s, 1, 'shortage', [{ at: delivered + 3 * H, text: 'Two cartons crushed' }]);
const txt = ev.map((e) => e.what).join(' | ');
ok('evidence comes from the event log, in time order', /Picked up/.test(txt) && /Delivered at .* 30 h after plan/.test(txt) && /Truck broke down/.test(txt) && /36 of 40 \(4 short\)/.test(txt) && /Two cartons crushed/.test(txt) && /Proof of delivery/.test(txt) && ev.every((e, i) => !i || ev[i - 1].at <= e.at), txt);
ok('a delay claim leaves the count out', !evidenceFor(s, 1, 'delay').some((e) => /short/.test(e.what)) && evidenceFor(s, 1, 'delay').some((e) => /30 h after plan/.test(e.what)));

const claim: Claim = { id: 'CL1', shipmentId: 'X', legSeq: 1, partyId: 'DLV', kind: 'shortage', amount: 48000, ccy: 'INR', description: '4 fridges short', from: 'receipt' };
const step = (id: string, at: number, e: Record<string, unknown>): KernelEvent => ({ ...base('CL1'), id, occurredAt: at, recordedAt: at, claimId: 'CL1', ...e }) as KernelEvent;
const opened: KernelEvent = { ...base('CL1'), id: 'o', type: 'CLAIM_OPENED', claim, occurredAt: delivered + D, recordedAt: delivered + D };
let c = projectClaims([...evs, opened], ships).get('CL1')!;
ok('the clocks start at delivery of the leg', c.startsAt === delivered && c.noticeDue === delivered && c.barDue === delivered + 180 * D && c.status === 'Open');
const ck = clockOf(c, now);
ok('the notice clock runs first, and shows when it is missed', !!ck && ck.which === 'notice' && ck.missed === now > delivered);
c = projectClaims([...evs, opened, step('n', delivered + 2 * D, { type: 'CLAIM_NOTICE_SENT', ref: 'N-1' })], ships).get('CL1')!;
ok('after notice, the time bar clock runs', c.status === 'Notice given' && clockOf(c, now)!.which === 'bar' && c.noticeRef === 'N-1');
ok('missing actual booking date stays unknown', c.bookingNoticeDue == null);
const booking = { code: 'BOOKED' as const, plannedAt: delivered - 200 * D, act: delivered - 190 * D, locationId: 'BHW' };
const withBooking = { ...s, legs: s.legs.map(l => ({ ...l, milestones: [booking, ...l.milestones] })) };
const bookedClaim = projectClaims([opened], new Map([['X', withBooking]])).get('CL1')!;
ok('section 16 uses actual booking, even if already overdue at handover', bookedClaim.bookingNoticeDue === delivered - 10 * D && bookedClaim.noticeDue === bookedClaim.bookingNoticeDue);
const contractClaim = projectClaims([{ ...opened, claim: { ...claim, noticeDays: 2, barDays: 30 } } as KernelEvent], new Map([['X', withBooking]])).get('CL1')!;
ok('contract reminders override while separate booking deadline remains visible', contractClaim.noticeDue === delivered + 2 * D && contractClaim.bookingNoticeDue === bookedClaim.bookingNoticeDue);
const filedFirst = projectClaims([...evs, opened, step('f-first', delivered + 3 * D, { type: 'CLAIM_FILED', ref: 'F1' })], ships).get('CL1')!;
ok('filing alone does not invent a carrier notice', filedFirst.status === 'Filed' && filedFirst.noticeAt == null && clockOf(filedFirst, now)?.which === 'notice');
const noticedAfter = projectClaims([...evs, opened, step('f-first', delivered + 3 * D, { type: 'CLAIM_FILED', ref: 'F1' }), step('n-after', delivered + 4 * D, { type: 'CLAIM_NOTICE_SENT', ref: 'N2' })], ships).get('CL1')!;
ok('explicit notice after filing is recorded without changing filed status', noticedAfter.status === 'Filed' && noticedAfter.noticeAt === delivered + 4 * D && noticedAfter.noticeRef === 'N2' && clockOf(noticedAfter, now) === null);
const settled = [...evs, opened, step('n', delivered + 2 * D, { type: 'CLAIM_NOTICE_SENT' }), step('f', delivered + 3 * D, { type: 'CLAIM_FILED', ref: 'C-7' }), step('s', delivered + 6 * D, { type: 'CLAIM_SETTLED', recovered: 36000, ccy: 'INR', note: 'paid' }), step('z', delivered + 7 * D, { type: 'CLAIM_CLOSED', outcome: 'rejected' })];
const cs = projectClaims(settled, ships);
c = cs.get('CL1')!;
ok('filed, then settled: no clock, the recovery recorded, a later rejection ignored', c.status === 'Settled' && clockOf(c, now) === null && c.recoveredInr === 36000 && c.filedRef === 'C-7');
ok('the contract\'s own limits replace the convention\'s', projectClaims([...evs, { ...opened, claim: { ...claim, noticeDays: 2, barDays: 30 } } as KernelEvent], ships).get('CL1')!.barDue === delivered + 30 * D);
ok('a step for an unknown claim changes nothing', projectClaims([...evs, step('q', now, { type: 'CLAIM_SETTLED', claimId: 'NOPE', recovered: 5, ccy: 'INR' })], ships).size === 0);
const usd = projectClaims([...evs, { ...opened, claim: { ...claim, ccy: 'USD', amount: 100 } } as KernelEvent], ships).get('CL1')!;
ok('amounts are converted to INR', usd.amountInr > 100 * 50);

// recovered amounts in gross margin
const rec = recoveredByShipment(cs);
const none = () => ({ source: 'none', expected: [] }) as never;
const rows = buildRows({ from: 0, to: now }, ships.values(), [], none, new Map(), new Map(), () => 100000, () => rec.get('X') ?? 0);
const rows0 = buildRows({ from: 0, to: now }, ships.values(), [], none, new Map(), new Map(), () => 100000);
rows[0].costInr = 80000; rows0[0].costInr = 80000;
ok('a recovered claim raises gross margin by what was recovered', MEASURE.margin.calc(rows).value === 56000 && MEASURE.margin.calc(rows0).value === 20000, `${MEASURE.margin.calc(rows0).value} → ${MEASURE.margin.calc(rows).value}`);
ok('and the margin rate with it', Math.abs(MEASURE.marginPct.calc(rows).value! - 0.56) < 1e-9);
done();
