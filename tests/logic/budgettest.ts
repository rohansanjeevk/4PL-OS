// SLA budget: late deliveries the month can still absorb against a client's on-time target, from measured
// deliveries plus an estimate of those still due, with the shipments most likely to be late ranked first.
import { ok, done } from './_ok';
import { chanceAbove, projectTargets, slaBudget, targetFor } from '../../src/kernel/slabudget';
import type { ShipmentState } from '../../src/kernel/types';

const H = 3600_000,
  D = 24 * H;
const now = Date.UTC(2026, 11, 16, 12);
const from = Date.UTC(2026, 11, 1);
const ship = (id: string, o: Partial<ShipmentState>, client = 'KES'): ShipmentState => ({ id, plan: { ref: id, clientId: client, origin: 'A', destination: 'B', incoterm: 'FOB', refs: {}, legs: [], weightKg: 1, pieces: 1 }, createdAt: from, legs: [], status: 'In transit', currentLeg: 1, plannedEta: now + 3 * D, predictedEta: now + 3 * D, driftH: 0, lastEventAt: now, modes: ['ocean'], events: [], disruptions: [], podUploaded: false, ...o }) as ShipmentState;

const t = projectTargets([
  { type: 'CLIENT_TARGET_SET', clientId: 'KES', onTime: 0.92, recordedAt: 1, actor: 'u1' },
  { type: 'CLIENT_TARGET_SET', clientId: 'VEL', onTime: 0.3, recordedAt: 2, actor: 'u1' },
  { type: 'CLIENT_TARGET_SET', clientId: 'NWA', onTime: 0.9, recordedAt: 3, actor: 'u1' },
  { type: 'CLIENT_TARGET_SET', clientId: 'NWA', onTime: null, recordedAt: 4, actor: 'u1' },
] as never);
ok('a set target is used; an absurd one is ignored; a cleared one goes back to the tier default', targetFor('KES', t).value === 0.92 && targetFor('KES', t).source === 'set' && targetFor('VEL', t).source === 'default' && targetFor('NWA', t).source === 'default' && targetFor('AUR', t).value === 0.95);

ok('chance above a limit from a quantile grid', chanceAbove(Array.from({ length: 21 }, (_, i) => i * 10), 100) === 0.5 && chanceAbove(new Array(21).fill(0), 5) === 0 && chanceAbove(new Array(21).fill(50), 5) === 1);

// 18 delivered, 1 late; 2 due this month on predicted ETA, one predicted late; 1 due next month
const deliv = Array.from({ length: 18 }, (_, i) => ship(`d${i}`, { actualDelivery: from + i * D, status: 'Delivered' }));
const lateIds = new Set(['d0']);
const openA = ship('oA', { driftH: 50, predictedEta: now + 5 * D });
const openB = ship('oB', { driftH: 2 });
const openNext = ship('oN', { plannedEta: Date.UTC(2027, 0, 10), predictedEta: Date.UTC(2027, 0, 10) });
const other = ship('x', { actualDelivery: from + D }, 'VEL');
const b = slaBudget({ ships: [...deliv, openA, openB, openNext, other], clientId: 'KES', target: { value: 0.9, source: 'default' }, now, onTimeOf: (s) => !lateIds.has(s.id) });
ok('measured: 18 delivered, 1 late, only this client', b.delivered === 18 && b.late === 1);
ok('estimated on predicted ETA: 2 due, 1 expected late; next month not counted', b.due === 2 && b.expectedLate === 1 && b.basis === 'predicted ETA');
ok('allowed late is 10% of the 20 expected, so one more can be absorbed', b.allowedLate === 2 && b.left === 1);
ok('outlook on track while expected late fits the budget', b.verdict === 'on track');
ok('the shipment predicted late is ranked first', b.atRisk[0].s.id === 'oA' && b.atRisk.length === 2);
const tight = slaBudget({ ships: [...deliv, openA, openB], clientId: 'KES', target: { value: 0.95, source: 'set' }, now, onTimeOf: (s) => !lateIds.has(s.id) });
ok('a tighter target: 1 allowed, 1 used, the expected late one puts it at risk', tight.allowedLate === 1 && tight.left === 0 && tight.verdict === 'at risk');
const missed = slaBudget({ ships: deliv, clientId: 'KES', target: { value: 0.99, source: 'set' }, now, onTimeOf: (s) => !lateIds.has(s.id) });
ok('already more late than the target allows: out of reach', missed.verdict === 'missed' && missed.left < 0);

// with the twin
const grids = new Map([
  ['oA', Array.from({ length: 21 }, (_, i) => 10 + i * 5)], // 10–110 h late: grace 24 h -> mostly late
  ['oB', Array.from({ length: 21 }, (_, i) => -20 + i)], // -20 to 0 h: never late
  ['oN', new Array(21).fill(0)],
]);
const tw = slaBudget({ ships: [...deliv, openA, openB, openNext], clientId: 'KES', target: { value: 0.9, source: 'default' }, now, onTimeOf: (s) => !lateIds.has(s.id), grids });
ok('with the twin: chances replace the yes/no, and next month is excluded by its chance', tw.basis === 'twin' && Math.abs(tw.due - 2) < 1e-9 && tw.atRisk[0].s.id === 'oA' && tw.atRisk[0].chanceLate! > 0.8 && tw.atRisk.find((r) => r.s.id === 'oB')!.chanceLate === 0 && !tw.atRisk.some((r) => r.s.id === 'oN'));
const overdue = ship('oO', { plannedEta: now - 5 * D, predictedEta: now + D, driftH: 6 * 24 });
const tw2 = slaBudget({ ships: [overdue], clientId: 'KES', target: { value: 0.9, source: 'default' }, now, onTimeOf: () => true, grids: new Map([['oO', new Array(21).fill(0)]]) });
ok('a shipment already past plan beyond its grace is certainly late', tw2.atRisk[0].chanceLate === 1);
done();
