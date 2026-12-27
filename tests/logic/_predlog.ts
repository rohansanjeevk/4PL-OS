// A made-up log whose answers are known beforehand (#1404): read by predscoretest.ts and by the browser test of the screen.
import type { KernelEvent } from '../../src/kernel/types';

export const H = 3600_000,
  D = 24 * H;
export const t0 = Date.UTC(2026, 5, 1); // a Monday
let seq = 0;
const ev = (shipmentId: string, recordedAt: number, body: Record<string, unknown>, actor = 'asha') => ({ id: `e${seq++}`, aggregateId: shipmentId, shipmentId, occurredAt: recordedAt, recordedAt, source: 'manual', actor, ...body }) as unknown as KernelEvent;
export const PLAN = 10 * D; // planned door to door
/** A truck planned to deliver ten days after `start`. `delayH`: how late it leaves and is reported; `extraH`: what it loses after that. Null: no delivery reported. */
export const ship = (id: string, start: number, delayH: number, extraH: number | null, clientId = 'KES') => {
  const legs = [{ seq: 1, mode: 'road', partyId: 'VRL', from: 'INNSA', to: 'PNQ', details: {}, milestones: [{ code: 'DEPARTED', plannedAt: start + D, locationId: 'INNSA' }, { code: 'DELIVERED', plannedAt: start + PLAN, locationId: 'PNQ' }] }];
  const step = (code: string, at: number) => ev(id, at, { type: 'MILESTONE', classifier: 'ACT', code, legSeq: 1, at, locationId: 'INNSA' });
  return [
    ev(id, start, { type: 'SHIPMENT_CREATED', plan: { ref: id.toUpperCase(), clientId, origin: 'INNSA', destination: 'PNQ', incoterm: 'DAP', refs: {}, weightKg: 1, pieces: 1, legs } }),
    step('DEPARTED', start + D + delayH * H),
    ...(extraH == null ? [] : [step('DELIVERED', start + PLAN + (delayH + extraH) * H)]),
  ];
};
export const later = t0 + 60 * D;
// six are predicted well (the delay was reported at departure and nothing more happened), three lose 20 hours after that,
// one is never reported delivered
export const arrivals = [...[0, 1, 2, 3, 4, 5].flatMap((i) => ship(`a${i}`, t0 + i * H, i * 4, 0)), ...[6, 7, 8].flatMap((i) => ship(`a${i}`, t0 + i * H, 4, 20)), ...ship('a9', t0 + 9 * H, 0, null)];
const model = { mean: [], sd: [], w: [], b: 0, lambda: 1, modes: ['road'], trainedN: 100 };
const cell = { value: 1, n: 50 };
const leads = [{ leadH: 72, scored: 50, covered: 50, builtin: cell, learned: cell, change: { verdict: 'better' } }, { leadH: 24, scored: 50, covered: 50, builtin: cell, learned: cell, change: { verdict: 'flat' } }];
export const learned = [ev('_l', t0 + 8 * D, { type: 'LEARNED_ETA_CHECKED', key: 'k', after: 0, until: 1, model, leads, better: true }), ev('_l', t0 + 8 * D + 1, { type: 'LEARNED_ETA_ADOPTED', key: 'k' })];
const LATE = 200; // hours, past any allowance
const plan = (id: string, actions: { id: string; sid: string; pBase: number; pPlan: number }[], extra: { sid: string; pBase: number }[] = []) => ({
  id, ref: id, incidentId: 'i', incidentTitle: 'Port', createdAt: t0 + 5 * D, by: 'rules', mode: 'rules', transcript: [], options: 1, notices: [], carrierAsk: '', summary: '', watch: [], forecast: {}, exceptions: [], budgetInr: 1e6,
  actions: actions.map((x) => ({ ...x, kind: 'EXPRESS_ROAD', legSeq: 1, ref: x.sid.toUpperCase(), costInr: 1, savedH: 1, avoidedInr: 1 })),
  perShip: [...actions, ...extra].map((x) => ({ sid: x.sid, ref: x.sid.toUpperCase(), clientId: 'KES', plannedEta: t0 + PLAN, pBase: x.pBase, pPlan: 'pPlan' in x ? (x as { pPlan: number }).pPlan : x.pBase, etaPlan: t0 + PLAN })),
});
export const ops = [
  ...ship('m1', t0, 0, 0), // moved, on time
  ...ship('m2', t0, 0, LATE), // moved, late anyway
  ...ship('m3', t0, 0, 0), // refused, on time without it
  ...ship('m4', t0, 0, LATE), // refused, late without it
  ...ship('m5', t0, 0, null), // refused, never reported
  ...ship('m6', t0, 0, LATE), // approved, not carried out
  ...ship('w1', t0, 0, LATE), // warned, late
  ...ship('w2', t0, 0, 0), // warned, on time
  ev('w1', t0 + 4 * D, { type: 'RADAR_RAISED', exceptionId: 'exc:w1:RADAR:1' }, 'system'),
  ev('w1', t0 + 5 * D, { type: 'RADAR_RAISED', exceptionId: 'exc:w1:RADAR:2' }, 'system'),
  ev('w2', t0 + 4 * D, { type: 'RADAR_RAISED', exceptionId: 'exc:w2:RADAR:1' }, 'system'),
  ev('m1', t0 + 4 * D, { type: 'RADAR_RAISED', exceptionId: 'exc:m1:RADAR:1' }, 'system'),
  ev('m5', t0 + 4 * D, { type: 'RADAR_RAISED', exceptionId: 'exc:m5:RADAR:1' }, 'system'),
  ev('_ops', t0 + 5 * D, { type: 'OPS_PLAN', plan: plan('P1', [1, 2, 3, 4, 5, 6].map((i) => ({ id: `x${i}`, sid: `m${i}`, pBase: 0.8, pPlan: 0.3 }))) }, 'system'),
  ev('_ops', t0 + 5 * D + H, { type: 'OPS_PLAN_DECIDED', planId: 'P1', approved: ['x1', 'x2', 'x6'], auto: false }),
  ...['m1', 'm2'].map((s) => ev(s, t0 + 5 * D + H, { type: 'MITIGATION', kind: 'EXPRESS_ROAD', legSeq: 1, costInr: 1, planId: 'P1' })),
  ev('_ops', t0 + 6 * D, { type: 'OPS_PLAN', plan: plan('P2', [{ id: 'y1', sid: 'w1', pBase: 0.7, pPlan: 0.2 }]) }, 'system'),
];
const prop = (id: string, shadow = false) => ev('_agent', t0 + D, { type: 'AGENT_PROPOSED', duty: 'lead.exceptions', shadow, withdrawn: [], proposals: [{ id, duty: 'lead.exceptions', simulated: true, action: 'chase', target: { kind: 'exception', id: `x${id}`, ref: id, shipmentId: 'm1' }, key: id, title: `Chase ${id}`, reason: '', evidence: [], moneyInr: 0, contacts: 'carrier' }] }, 'system');
const decide = (id: string, decision: string) => ev('_agent', t0 + D + 1, { type: 'AGENT_DECIDED', proposalId: id, duty: 'lead.exceptions', decision });
const did = (id: string) => ev('_agent', t0 + D + 2, { type: 'AGENT_DONE', proposalId: id, duty: 'lead.exceptions', action: 'chase', alone: false, moneyInr: 0, effects: [], limits: { perDay: 0, perActionInr: 0, perDayInr: 0 } });
const turned = (id: string, good: boolean) => ev('_agent', t0 + 2 * D, { type: 'AGENT_OUTCOME', duty: 'lead.exceptions', items: [{ proposalId: id, good, why: 'News came in after the chase.' }] }, 'system');
export const agents = [prop('G'), decide('G', 'approved'), did('G'), turned('G', true), prop('B'), decide('B', 'approved'), did('B'), turned('B', false), prop('N'), decide('N', 'approved'), did('N'), prop('R'), decide('R', 'refused'), prop('S', true)];
const inv = (id: string) => ev(id, t0, { type: 'INVOICE_RECEIVED', invoice: { id, partyId: 'VRL', number: id.toUpperCase(), ccy: 'INR', date: t0, total: 1000, lines: [] } });
const dispute = (id: string, amount: number) => ev(id, t0 + D, { type: 'INVOICE_DISPUTED', invoiceId: id, lines: [1], amount, note: '' });
const settle = (id: string, credit: number) => ev(id, t0 + 5 * D, { type: 'DISPUTE_SETTLED', invoiceId: id, credit });
const kase = (id: string, amountInr: number) => ev(`_r${id}`, t0 + D, { type: 'RECOVERY_RAISED', case: { id, type: 'rebate', partyId: 'VRL', ccy: 'INR', amount: amountInr, amountInr, description: 'x', evidence: [], source: { kind: 'finding', findingId: id, rule: 'tier-missed' } } });
export const money = [
  ...['i1', 'i2', 'i3', 'i4', 'i5'].map(inv),
  dispute('i1', 200), settle('i1', 100), // half came back
  dispute('i2', 200), settle('i2', 0), // nothing
  dispute('i3', 200), // still open
  dispute('i4', 200), ev('i4', t0 + 6 * D, { type: 'INVOICE_APPROVED', invoiceId: 'i4', amount: 1000 }), // approved, no credit recorded
  ev('i5', t0 + D, { type: 'INVOICE_LINE_OVERRIDE', invoiceId: 'i5', line: 1, reason: 'agreed by phone' }), // accepted by a person
  kase('c1', 500), ev('_rc1', t0 + 9 * D, { type: 'RECOVERY_REALISED', caseId: 'c1', how: 'credit-note', ref: 'CN1', amount: 400, amountInr: 400 }),
  kase('c2', 500), ev('_rc2', t0 + 9 * D, { type: 'RECOVERY_REJECTED', caseId: 'c2', note: 'no' }),
  kase('c3', 500),
];
const limits = { perBookingInr: 0, perDayInr: 0 };
const book = (i: number, landsH: number, decision: 'made' | 'refused' = 'made') => {
  const load = `L${i}`, sid = `b${i}`, at = t0 + i * 60_000, due = at + PLAN;
  return [
    ev(load, at, { type: 'AGENT_BOOKING_PROPOSED', proposal: { id: `BP${i}`, agent: 'carrier', loadId: load, loadRef: load, legs: [], totalInr: 1, plannedDelivery: due, requiredAt: due + 24 * H, arrival: { p10: due - 5 * H, p50: due, p90: due + 5 * H }, waits: [], limits, simulated: true } }, 'system'),
    decision === 'made'
      ? ev(load, at + 1, { type: 'AGENT_BOOKING_MADE', proposalId: `BP${i}`, loadId: load, alone: false, costInr: 1, legs: [{ legSeq: 1, partyId: 'VRL', rateInr: 1, priceKind: 'contract', tenderId: 't' }], limits, simulated: true })
      : ev(load, at + 1, { type: 'AGENT_BOOKING_DECIDED', proposalId: `BP${i}`, decision: 'refused', limits }),
    ev(load, at + 2, { type: 'LOAD_BOOKED', loadId: load, bookedShipmentId: sid }),
    ...ship(sid, at + 3, 0, landsH),
  ];
};
// ten bookings: seven inside the range, two outside it but by the date needed, one past both; and one refused
export const books = [...[0, 1, 2, 3, 4, -4, -3].flatMap((h, i) => book(i, h)), ...book(7, 10), ...book(8, -10), ...book(9, 40), ...book(10, 40, 'refused')];
