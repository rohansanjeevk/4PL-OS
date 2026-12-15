// Month-end forecast: measured deliveries are counted as they are, open shipments are drawn from their
// forecast, the range brackets a known answer, cost is never summed across measured and estimated, and
// kept forecasts are scored on whether the actual landed inside their range.
import { ok, done } from './_ok';
import { delayAtU, monthEnd, monthOf, projectForecasts, score } from '../../src/kernel/monthend';
import type { ExceptionState, ShipmentState } from '../../src/kernel/types';

const H = 3600_000,
  D = 24 * H;
const now = Date.UTC(2026, 11, 16, 12);
const { from, to, month } = monthOf(now);
ok('month bounds', month === '2026-12' && from === Date.UTC(2026, 11, 1) && to === Date.UTC(2027, 0, 1));
ok('quantile interpolation', delayAtU([0, 10, 20], 0.5) === 10 && delayAtU([0, 10, 20], 0.25) === 5);
const ship = (id: string, o: Partial<ShipmentState>): ShipmentState => ({ id, plan: { ref: id, clientId: 'KES', origin: 'A', destination: 'B', incoterm: 'FOB', refs: {}, legs: [], weightKg: 1, pieces: 1 }, createdAt: from, legs: [], status: 'In transit', currentLeg: 1, plannedEta: now, predictedEta: now, driftH: 0, lastEventAt: now, modes: ['ocean'], events: [], disruptions: [], podUploaded: false, ...o }) as ShipmentState;
// 10 delivered this month, 8 on time; 10 open, due in 5 days, half certain on time (delay 0), half certain late (delay 100 h)
const done10 = Array.from({ length: 10 }, (_, i) => ship(`d${i}`, { actualDelivery: from + (i + 1) * D, plannedEta: from + (i + 1) * D, status: 'Delivered' }));
const open10 = Array.from({ length: 10 }, (_, i) => ship(`o${i}`, { plannedEta: now + 5 * D }));
const grids = new Map(open10.map((s, i) => [s.id, new Array(21).fill(i < 5 ? 0 : 100)]));
const onTime = new Set(done10.slice(0, 8).map((s) => s.id));
const exc: ExceptionState[] = Array.from({ length: 28 }, (_, i) => ({ id: `x${i}`, shipmentId: 'd0', rule: 'R', title: '', detail: '', severity: 'low', legSeq: 1, openedAt: now - i * D - H, ackDueAt: 0, resolveDueAt: 0, state: 'open', comments: [] }));
const m = monthEnd({ ships: [...done10, ...open10], exceptions: exc, grids, costOf: (s) => (s.id.startsWith('d') ? 1000 : 500), onTimeOf: (s) => onTime.has(s.id), f: {}, now, runs: 200 });
ok('measured so far is exactly what happened', m.delivered === 10 && m.onTimeSoFar === 0.8 && m.costSoFarInr === 10000);
ok('certain futures give a certain landing: 20 deliveries, 13 of 20 on time', m.deliveredBand.p10 === 20 && m.deliveredBand.p90 === 20 && Math.abs(m.onTimeBand.p50 - 13 / 20) < 1e-9, JSON.stringify(m.onTimeBand));
ok('estimated cost still due is kept apart from measured cost', m.costDueInr!.p50 === 5000 && m.costSoFarInr === 10000);
ok('exceptions: so far plus the recent daily rate for the days left', m.excSoFar === 16 && m.excBand.p50 >= 16 + 13 && m.excBand.p50 <= 16 + 17, JSON.stringify(m.excBand));
const late = new Map(open10.map((s) => [s.id, new Array(21).fill(30 * 24)])); // all land next month
const m2 = monthEnd({ ships: [...done10, ...open10], exceptions: [], grids: late, costOf: () => null, onTimeOf: (s) => onTime.has(s.id), f: {}, now, runs: 100 });
ok('shipments forecast to land next month do not count this month', m2.deliveredBand.p90 === 10 && m2.onTimeBand.p50 === 0.8 && m2.costDueInr === null);
const spread = new Map(open10.map((s) => [s.id, Array.from({ length: 21 }, (_, i) => -48 + i * 12)])); // -48 h to +192 h
const m3 = monthEnd({ ships: [...done10, ...open10], exceptions: [], grids: spread, costOf: () => null, onTimeOf: (s) => onTime.has(s.id), f: {}, now, runs: 1000, seed: 3 });
ok('an uncertain future gives a range around the expected value', m3.onTimeBand.p10 < m3.onTimeBand.p50 && m3.onTimeBand.p50 < m3.onTimeBand.p90 && m3.onTimeBand.p10 >= 0.4 && m3.onTimeBand.p90 <= 0.9, JSON.stringify(m3.onTimeBand));
ok('the cumulative line is measured to today and a band after', m.daily[0].actual === 0 && m.daily[14].actual === 10 && m.daily[30].band!.p50 === 20 && m.daily[5].band === undefined);
ok('a client filter keeps to that client', monthEnd({ ships: [...done10, ship('v', { plan: { ...done10[0].plan, clientId: 'VEL' }, actualDelivery: from + D })], exceptions: [], grids: new Map(), costOf: () => null, onTimeOf: () => true, f: { client: 'VEL' }, now }).delivered === 1);
const kept = projectForecasts([{ type: 'MONTH_FORECAST_KEPT', actor: 'u1', month: '2026-11', scope: {}, madeAt: 1, onTime: { p10: 0.7, p50: 0.8, p90: 0.9 }, delivered: { p10: 90, p50: 100, p90: 110 }, exceptions: { p10: 20, p50: 25, p90: 30 } } as never]);
const sc = score(kept[0], { onTime: 0.85, delivered: 120, exceptions: 22 });
ok('a kept forecast is scored on whether the actual landed inside its range', sc.onTime && !sc.delivered && sc.exceptions);
done();
