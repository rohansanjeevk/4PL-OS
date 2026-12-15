// Value delivered: measured and estimated figures stay apart, nothing is counted twice, scope and period hold.
import { valueDelivered, DEFAULT_ASSUMPTIONS } from '../../src/kernel/value';
import type { InvoiceState } from '../../src/kernel/audit';
import type { PlanState } from '../../src/kernel/ops';
import type { StagingItem } from '../../src/kernel/intake';
import type { ExceptionState, ShipmentState } from '../../src/kernel/types';

let fails = 0;
const ok = (name: string, cond: boolean, extra = '') => {
  if (!cond) fails++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${extra ? ` | ${extra}` : ''}`);
};
const D = 864e5, H = 36e5, now = Date.UTC(2026, 11, 15, 10);
const f = { from: now - 30 * D, to: now };
const ship = (id: string, client: string, late?: number): ShipmentState => ({ id, plan: { ref: `R-${id}`, clientId: client }, modes: ['road'], plannedEta: now - 5 * D, actualDelivery: late == null ? undefined : now - 5 * D + late * H }) as never;
const shipments = new Map([ship('S1', 'A', 1), ship('S2', 'A', 30), ship('S3', 'B', 2), ship('S4', 'B')].map((s) => [s.id, s]));
const inv = (number: string, sid: string, over: number, at: number, extra: Partial<InvoiceState> = {}): InvoiceState => ({ id: number, number, partyId: 'MAEU', ccy: 'INR', lines: [], total: 0, date: at, receivedAt: at, receivedBy: 'u', source: 'x', matches: [{ shipmentId: sid }], holds: [], status: over ? 'Review' : 'Clean', overbilled: over, overbilledInr: over, ...extra }) as never;
const invoices = [inv('I1', 'S1', 5000, now - 3 * D), inv('I2', 'S3', 1200, now - 4 * D, { status: 'Disputed', credit: 1000 } as never), inv('I3', 'S1', 0, now - 2 * D), inv('I4', 'S3', 0, now - 2 * D), inv('I5', 'S1', 9000, now - 60 * D)];
const act = (id: string, sid: string, client: string, cost: number, avoided: number) => ({ id, sid, clientId: client, costInr: cost, avoidedInr: avoided }) as never;
const plan = (id: string, decidedAt: number | null, approved: string[]): PlanState => ({ id, ref: `OPS-${id}`, incidentTitle: 'Port congestion', createdAt: now - 6 * D, actions: [act('a1', 'S1', 'A', 5000, 12000), act('a2', 'S2', 'A', 7000, 9000), act('a3', 'S3', 'B', 4000, 20000)], perShip: [{ sid: 'S1', clientId: 'A', pBase: 0.6, pPlan: 0.2 }, { sid: 'S2', clientId: 'A', pBase: 0.7, pPlan: 0.5 }, { sid: 'S3', clientId: 'B', pBase: 0.5, pPlan: 0.1 }, { sid: 'S4', clientId: 'B', pBase: 0.4, pPlan: 0.4 }], decided: decidedAt == null ? undefined : { at: decidedAt, by: 'u', approved, auto: false } }) as never;
const plans = [plan('P1', now - 5 * D, ['a1', 'a3']), plan('P2', null, []), plan('P3', now - 50 * D, ['a1', 'a2', 'a3']), plan('P4', now - 2 * D, [])];
const exc = (rule: string, sid: string, at: number): ExceptionState => ({ id: `${rule}${sid}${at}`, rule, shipmentId: sid, openedAt: at, title: `${rule} on ${sid}` }) as never;
const exceptions = [exc('RADAR', 'S1', now - 3 * D), exc('RADAR', 'S3', now - 2 * D), exc('FREE_TIME', 'S3', now - D), exc('ETA_DRIFT', 'S1', now - D), exc('RADAR', 'S1', now - 45 * D)];
const stage = (status: string, at: number, n: number): StagingItem => ({ id: `${status}${at}`, status, postedAt: status === 'posted' ? at : undefined, candidates: Array.from({ length: n }, () => ({})) }) as never;
const staging = [stage('posted', now - 2 * D, 4), stage('posted', now - 3 * D, 6), stage('pending', now - D, 9), stage('posted', now - 40 * D, 50)];
const ctx = { invoices, plans, staging, exceptions, shipments };

const v = valueDelivered(f, ctx);
const L = Object.fromEntries(v.lines.map((l) => [l.id, l]));
ok('overbilling is summed from invoices received in the period only', v.measuredInr === 6200 && L.overbilling.items.length === 2 && L.overbilling.basis === 'measured', L.overbilling.headline);
ok('credits are reported inside it, not added on top', v.recoveredInr === 1000 && v.measuredInr === 6200);
ok('only approved moves of plans decided in the period count', v.estimatedInr === 12000 - 5000 + (20000 - 4000) && L.plans.items.length === 1 && L.plans.basis === 'estimated', L.plans.items[0].sub);
ok('the plan line reports how it turned out for delivered shipments', L.plans.items[0].sub!.includes('1 of 3 late') && L.plans.items[0].sub!.includes('1.8 expected'));
ok('the estimate states its assumption', L.plans.how.includes('assumption') && L.plans.how.includes('18,000'));
ok('early warnings count radar and free-time exceptions in the period', L.warnings.amount === 3 && L.warnings.unit === 'count' && L.warnings.headline.startsWith('2 shipments'), L.warnings.headline);
ok('hours come from posted updates and clean invoices at the stated minutes', Math.abs(v.hours - (10 * 3 + 2 * 12) / 60) < 1e-9 && L.hours.basis === 'estimated', L.hours.headline);
ok('changing the minutes changes only the hours', (() => { const w = valueDelivered(f, ctx, { minutesPerUpdate: 6, minutesPerInvoice: 12 }); return Math.abs(w.hours - (10 * 6 + 2 * 12) / 60) < 1e-9 && w.measuredInr === v.measuredInr && w.estimatedInr === v.estimatedInr; })());
ok('measured and estimated rupees are kept as two figures', v.measuredInr !== v.estimatedInr && v.lines.filter((l) => l.unit === 'INR').map((l) => l.basis).join() === 'measured,estimated');
const a = valueDelivered({ ...f, client: 'A' }, ctx);
const b = valueDelivered({ ...f, client: 'B' }, ctx);
ok('a client filter splits the figures without losing or doubling any', a.measuredInr === 5000 && b.measuredInr === 1200 && a.estimatedInr === 7000 && b.estimatedInr === 16000 && a.measuredInr + b.measuredInr === v.measuredInr && a.estimatedInr + b.estimatedInr === v.estimatedInr);
const none = valueDelivered({ from: now - 400 * D, to: now - 300 * D }, ctx);
ok('an empty period says so in words', none.measuredInr === 0 && none.estimatedInr === 0 && none.lines.every((l) => l.headline.length > 10), none.lines.map((l) => l.headline).join(' / '));
ok('default assumptions are stated', DEFAULT_ASSUMPTIONS.minutesPerUpdate === 3 && DEFAULT_ASSUMPTIONS.minutesPerInvoice === 12);

console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
