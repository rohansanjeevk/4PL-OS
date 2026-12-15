// Workspaces, hand-registered shipments, master data and My work.
import { inWorkspace, stampWorkspace, manualLegs, checkNewShipment, projectReference, projectWork, myWork, draftHandover, refId, type NewShipment } from '../../src/kernel/work';
import { applyReference, CLIENTS, CLIENT, PARTIES, LOCATIONS, LOC } from '../../src/kernel/ref';
import { project } from '../../src/kernel/projector';
import { deriveExceptions } from '../../src/kernel/rules';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import type { KernelEvent } from '../../src/kernel/types';

let fails = 0;
const ok = (name: string, cond: boolean, extra = '') => {
  if (!cond) fails++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${extra ? ` | ${extra}` : ''}`);
};
const H = 36e5, D = 864e5, now = Date.UTC(2026, 11, 15, 10);
const base = (id: string, sid: string, t: number) => ({ id, aggregateId: sid, shipmentId: sid, occurredAt: t, recordedAt: t, source: 'manual' as const, actor: 'u1' });

// 1. stamping and the two books
const ev = { ...base('e1', 'S1', now), type: 'EXC_ACK', exceptionId: 'x' } as KernelEvent;
const stamped = stampWorkspace('events/e1', { kind: 'event', event: ev }, 'live') as { event: KernelEvent };
ok('live write is stamped', stamped.event.ws === 'live');
ok('sandbox write is not stamped', (stampWorkspace('events/e1', { kind: 'event', event: ev }, 'sandbox') as { event: KernelEvent }).event.ws === undefined);
const batch = stampWorkspace('events/b', { kind: 'batch', events: [ev, ev] }, 'live') as { events: KernelEvent[] };
ok('batch events are stamped', batch.events.every((e) => e.ws === 'live'));
ok('staging doc is stamped', (stampWorkspace('staging/s1', { id: 's1' }, 'live') as { ws?: string }).ws === 'live');
ok('live event hidden from sandbox', !inWorkspace(stamped.event, 'sandbox') && inWorkspace(stamped.event, 'live'));
ok('sandbox event hidden from live', inWorkspace(ev, 'sandbox') && !inWorkspace(ev, 'live'));
const mod = { ...base('m1', '_evo', now), type: 'MODULE_PROMOTED', moduleId: 'm', kind: 'eta', expectedLift: 0.1, auto: false } as unknown as KernelEvent;
ok('evolved code is shared by both', inWorkspace(mod, 'live') && inWorkspace(mod, 'sandbox'));

// 2. a simulated book and a live book in one log stay apart
const sim: KernelEvent[] = [];
for (let i = 0; i < 40; i++) {
  const { id, plan, createdAt } = makePlan(i, 4242, now);
  plan.ref = `SIM-${i}`;
  const c = creationEvent(id, plan, createdAt);
  sim.push(c, ...dueEvents(project([c], now).get(id)!, new Set(), now));
}
const input: NewShipment = {
  clientId: 'ACME', incoterm: 'DAP', pieces: 12, weightKg: 8400, refs: { MBL: 'MAEU123456789', PO: ' ' },
  legs: [
    { mode: 'ocean', partyId: 'MAEU', from: 'CNSHA', to: 'INNSA', departAt: now + 2 * D, arriveAt: now + 20 * D, customs: true, carrierRef: 'Maersk Kensington 104W' },
    { mode: 'road', partyId: 'DLV', from: 'INNSA', to: 'BHW', departAt: now + 23 * D, arriveAt: now + 23 * D + 8 * H },
  ],
};
ok('a complete shipment has no problems', checkNewShipment(input).length === 0, checkNewShipment(input).join(' '));
ok('problems are caught', checkNewShipment({ ...input, clientId: '', legs: [{ ...input.legs[0], arriveAt: now }, { ...input.legs[1], from: 'BHW' }] }).length >= 3);
const legs = manualLegs(input.legs);
ok('ocean leg has the seven steps with clearance', legs[0].milestones.map((m) => m.code).join(',') === 'RECEIVED,LOADED,DEPARTED,ARRIVED,DISCHARGED,CUSTOMS_CLEARED,AVAILABLE');
ok('last road leg ends in delivery', legs[1].milestones.map((m) => m.code).join(',') === 'PICKED_UP,DELIVERED');
ok('steps are in time order', legs.flatMap((l) => l.milestones).every((m, i, a) => i === 0 || m.plannedAt >= a[i - 1].plannedAt));
ok('no reference is invented', JSON.stringify(legs[0].details) === JSON.stringify({ vessel: 'Maersk Kensington 104W' }) && Object.keys(legs[1].details).length === 0);
const plan = { ref: '4PL-2612-0001', clientId: 'ACME', origin: 'CNSHA', destination: 'BHW', incoterm: 'DAP', refs: { MBL: 'MAEU123456789' }, legs, weightKg: 8400, pieces: 12 };
const live: KernelEvent[] = [
  { ...base('c1', 'SLIVE', now), type: 'SHIPMENT_CREATED', plan, ws: 'live' } as KernelEvent,
  { ...base('r1', 'SLIVE', now + 1), type: 'SHIPMENT_REF_SET', key: 'Container', value: ' MSKU1234567 ', ws: 'live' } as KernelEvent,
  { ...base('r2', 'SLIVE', now + 2), type: 'SHIPMENT_REF_SET', key: 'MBL', value: '', ws: 'live' } as KernelEvent,
  { ...base('k1', '_ref', now), type: 'REF_CLIENT_SET', client: { id: 'ACME', name: 'Acme Foods Pvt Ltd', short: 'Acme', sla: 'premium' }, ws: 'live' } as KernelEvent,
  { ...base('k2', '_ref', now), type: 'REF_PARTY_SET', party: { id: 'XPRS', name: 'Xpress Roadlines', kind: 'road', code: 'XPRS', feed: 'Manual / email' }, ws: 'live' } as KernelEvent,
  { ...base('k3', '_ref', now), type: 'REF_LOCATION_SET', location: { id: 'PNQ-DC', name: 'Pune DC', code: 'PNQ-DC', kind: 'dc', country: 'IN', lat: 18.6, lon: 73.8, tz: 'Asia/Kolkata' }, ws: 'live' } as KernelEvent,
];
const all = [...sim, ...live].sort((a, b) => a.recordedAt - b.recordedAt);
const liveEv = all.filter((e) => inWorkspace(e, 'live')), sandEv = all.filter((e) => inWorkspace(e, 'sandbox'));
const nP = PARTIES.length, nL = LOCATIONS.length;
applyReference(projectReference(liveEv), false);
ok('live lists only the team\'s clients', CLIENTS.map((c) => c.id).join() === 'ACME' && CLIENT.KES?.short === 'Kestrel', 'sample clients stay resolvable');
ok('added carrier and place are listed with the built-in ones', PARTIES.length === nP + 1 && LOCATIONS.length === nL + 1 && LOC['PNQ-DC'].name === 'Pune DC');
const liveShips = project(liveEv, now);
ok('live book holds one shipment', liveShips.size === 1 && !!liveShips.get('SLIVE'));
const s = liveShips.get('SLIVE')!;
ok('references can be added and removed later', s.plan.refs.Container === 'MSKU1234567' && !('MBL' in s.plan.refs), JSON.stringify(s.plan.refs));
ok('hand-registered shipment is not simulated', !s.plan.sim && dueEvents(s, new Set(), now + 30 * D).length === 0, 'the simulator writes nothing for it');
applyReference(projectReference(sandEv), true);
ok('sandbox lists the sample clients again', CLIENTS.length === 4 && PARTIES.length === nP && !LOC['PNQ-DC']);
const sandShips = project(sandEv, now);
ok('sandbox book holds only simulated shipments', sandShips.size === 40 && !sandShips.get('SLIVE'));

// 3. a live shipment left alone raises exceptions on its own clocks
applyReference(projectReference(liveEv), false);
const later = project(liveEv, now + 6 * D);
const exc = deriveExceptions(later, liveEv, now + 6 * D);
ok('an untouched live shipment raises an exception', exc.some((x) => x.shipmentId === 'SLIVE' && (x.state === 'open' || x.state === 'acknowledged')), exc.map((x) => x.rule).join(','));

// 3b. freight registered part-way through its journey does not arrive already past its SLA
const midway = manualLegs([{ mode: 'ocean', partyId: 'MAEU', from: 'CNSHA', to: 'INNSA', departAt: now - 9 * D, arriveAt: now + 9 * D, customs: true }]);
const midEv = [{ ...base('c9', 'SMID', now), type: 'SHIPMENT_CREATED', plan: { ...plan, ref: '4PL-2612-0009', legs: midway, destination: 'INNSA' }, ws: 'live' } as KernelEvent];
const midExc = deriveExceptions(project(midEv, now + H), midEv, now + H).filter((x) => x.shipmentId === 'SMID');
ok('its exceptions open when it is registered, not at the old planned time', midExc.length > 0 && midExc.every((x) => x.openedAt >= now && x.ackDueAt > now), midExc.map((x) => `${x.rule} ack due in ${((x.ackDueAt - now - H) / H).toFixed(1)} h`).join('; '));

// 4. my work and handover
const mineId = exc[0]?.id ?? 'none';
const withAssign = [...liveEv, { ...base('a1', mineId, now + 6 * D), shipmentId: 'SLIVE', type: 'EXC_ASSIGN', exceptionId: mineId, assignee: 'u1', ws: 'live' } as KernelEvent, { ...base('w1', '_work', now + 6 * D), type: 'SHIPMENT_WATCH', watchId: 'SLIVE', on: true, ws: 'live' } as KernelEvent];
const exc2 = deriveExceptions(project(withAssign, now + 6 * D), withAssign, now + 6 * D);
const pw = projectWork(withAssign, 'u1');
const w = myWork(exc2, project(withAssign, now + 6 * D), pw.watching, 'u1', now + 6 * D);
ok('assigned exception is in my queue, the rest in the team queue', w.mine.length === 1 && w.team.length === exc2.filter((x) => (x.state === 'open' || x.state === 'acknowledged') && !x.assignee).length, `mine ${w.mine.length}, team ${w.team.length}`);
ok('watched shipment is listed', w.watched.length === 1 && projectWork(withAssign, 'u2').watching.size === 0, 'watching is per person');
const note = draftHandover(w, project(withAssign, now + 6 * D), now + 6 * D, 2);
ok('handover draft names the shipment and the plans', note.includes('4PL-2612-0001') && note.includes('2 ops room plans'), '\n' + note);
const hand = [...withAssign, { ...base('h1', '_work', now + 6 * D), type: 'SHIFT_HANDOVER', handoverId: 'H1', text: note, open: { mine: 1, pastSla: 0, team: 0 }, ws: 'live' } as KernelEvent, { ...base('h2', '_work', now + 6 * D + 1), actor: 'u2', type: 'HANDOVER_READ', handoverId: 'H1', ws: 'live' } as KernelEvent];
const hw = projectWork(hand, 'u2');
ok('handover is recorded and marked read per person', hw.handovers.length === 1 && hw.handovers[0].readBy.has('u2') && !hw.handovers[0].readBy.has('u3'));
ok('ids from names', refId('Acme Foods Pvt Ltd', () => false) === 'ACME-FOODS' && refId('Acme', (id) => id === 'ACME') === 'ACME-2');

console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
