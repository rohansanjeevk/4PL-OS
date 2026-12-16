// Booking messages out (server/edi/booking.ts, issue #105 part 2): a load a person books in the live workspace
// gets one IFTMIN booking request per ocean leg in the team's outbox, built only from what the plan holds, with
// the EDIFACT service characters escaped, written once, and never for the system, the sandbox, an old booking
// or a leg already under way.
import { ok, done } from './_ok';
import { makePlan, creationEvent } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { LOC } from '../../src/kernel/ref';
import { projectOrders } from '../../src/kernel/orders';
import { readEdifact, el, tag, type Seg } from '../../server/edi/envelope';
import { buildIftmin, controlRef, localStamp, messageEventId, writeBookings, BOOKING_WINDOW_MS, type OutboxStore } from '../../server/edi/booking';
import { runTeam, type WorkerStore } from '../../server/worker/run';
import type { KernelEvent, ShipmentPlan } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 16, 6);
const D = 864e5;
const tricky = "Pumps 'heavy' + valves: 2? sets";

// a live shipment, booked from load L1, whose ocean leg is run by Hapag-Lloyd and starts in three days
function fixture(startIn = 3 * D) {
  for (let i = 0; i < 400; i++) {
    const p = makePlan(i, 31, now, 0, now + startIn);
    if (!p.plan.legs.some((l) => l.mode === 'ocean')) continue;
    const plan: ShipmentPlan = JSON.parse(JSON.stringify(p.plan));
    for (const l of plan.legs) {
      if (l.mode === 'ocean') l.partyId = 'HLCU';
      // a live booking carries no vessel, voyage or container (kernel.tsx bookLoadWith)
      l.details = l.details.equipment ? { equipment: l.details.equipment } : {};
    }
    plan.ref = '4PL-2612-0042';
    plan.refs = { PO: 'PO-881, PO-882', Load: 'LD-2612-0007' };
    plan.lines = [
      { sku: 'A1', description: tricky, qty: 4, needBy: now + 20 * D, site: plan.destination, po: 'PO-881' },
      { sku: 'B2', description: 'Spare seals', qty: 10, needBy: now + 20 * D, site: plan.destination, po: 'PO-882' },
    ];
    const created = { ...creationEvent(p.id, plan, now - 3600_000), ws: 'live' } as KernelEvent;
    return { id: p.id, plan, created, lane: p.plan.sim!.profile };
  }
  throw new Error('no fixture');
}
const f = fixture();
const booked = (over: Partial<KernelEvent> = {}) =>
  ({ id: `evt_manual_book_${f.id}`, aggregateId: 'L1', shipmentId: 'L1', type: 'LOAD_BOOKED', loadId: 'L1', bookedShipmentId: f.id, occurredAt: now - 60_000, recordedAt: now - 60_000, source: 'manual', actor: 'user-3f2a', ws: 'live', ...over }) as KernelEvent;
const ships = (evs: KernelEvent[]) => project(evs, now);
const leg = f.plan.legs.find((l) => l.mode === 'ocean')!;
const shipment = ships([f.created]).get(f.id)!;

// ---- the message itself ----
const built = buildIftmin({ sender: '4PLOS', shipment, leg, now });
ok('an ocean leg with a SCAC, UN/LOCODEs and known equipment is built', built.ok, built.ok ? '' : built.reason);
if (built.ok) {
  const ic = readEdifact(built.text);
  ok('round trip: our own reader accepts the interchange (UNT and UNZ counts and references)', ic.messages.length === 1 && ic.messages[0].type === 'IFTMIN');
  ok('sender and receiver: our id and the carrier SCAC', ic.sender === '4PLOS' && ic.receiver === 'HLCU', `${ic.sender} ${ic.receiver}`);
  ok('the interchange reference is the same for the same shipment and leg', ic.ref === controlRef(f.id, leg.seq) && controlRef(f.id, leg.seq) === controlRef(f.id, leg.seq) && /^\d+$/.test(ic.ref));
  const segs = ic.messages[0].segs;
  const find = (t: string, q = '') => segs.filter((s) => tag(s) === t && (!q || el(s, 1) === q));
  const one = (t: string, q = '') => find(t, q)[0] as Seg | undefined;
  ok('BGM: a booking request (335), original, under our shipment reference', el(one('BGM')!, 1) === '335' && el(one('BGM')!, 2) === f.plan.ref && el(one('BGM')!, 3) === '9');
  ok('free text with an apostrophe, plus, colon and question mark survives escaping', el(one('FTX', 'AAA')!, 4) === `${tricky}; Spare seals`, el(one('FTX', 'AAA')!, 4));
  ok('each purchase order is an RFF+ON, and the load an RFF+AAO', find('RFF').map((s) => `${el(s, 1, 0)}:${el(s, 1, 1)}`).join(',') === 'ON:PO-881,ON:PO-882,AAO:LD-2612-0007');
  ok('ports as UN/LOCODEs: loading (9) and discharge (11)', el(one('LOC', '9')!, 2) === LOC[leg.from].code && el(one('LOC', '11')!, 2) === LOC[leg.to].code);
  const dep = leg.milestones.find((m) => m.code === 'DEPARTED') ?? leg.milestones[0];
  ok("the planned departure in the port's own time zone", el(one('DTM', '133')!, 1, 1) === localStamp(dep.plannedAt, LOC[leg.from].tz));
  ok('carrier by SCAC on TDT and NAD+CA', el(one('TDT')!, 5, 0) === 'HLCU' && el(one('NAD', 'CA')!, 2, 0) === 'HLCU');
  ok('gross weight in kilograms and the pieces', el(one('MEA')!, 3, 1) === String(Math.round(f.plan.weightKg)) && el(one('GID')!, 2, 0) === String(f.plan.pieces));
  ok('equipment as an ISO 6346 size type', el(one('EQD')!, 3, 0) === ({ '20GP': '22G1', '40GP': '42G1', '40HC': '45G1' } as Record<string, string>)[String(leg.details.equipment)]);
  ok('a plan with no shipment reference is not written', !buildIftmin({ sender: '4PLOS', shipment: { ...shipment, plan: { ...shipment.plan, ref: '' } }, leg, now }).ok);
  ok('rule 7: no vessel, voyage, container or bill number is filled in', el(one('TDT')!, 2) === '' && el(one('EQD')!, 2) === '' && !find('RFF').some((s) => ['BM', 'BN', 'MB', 'VON'].includes(el(s, 1, 0))));
}
const roadLeg = f.plan.legs.find((l) => l.mode === 'road');
if (roadLeg) {
  const r = buildIftmin({ sender: '4PLOS', shipment, leg: { ...leg, partyId: roadLeg.partyId }, now });
  ok('a carrier without a SCAC is not written, with the reason', !r.ok && /no SCAC/.test(r.reason), r.ok ? '' : r.reason);
}
{
  const greek = buildIftmin({ sender: '4PLOS', shipment: { ...shipment, plan: { ...shipment.plan, lines: [{ sku: 'G', description: 'Αντλίες', qty: 1, needBy: now, site: 'x', po: 'P' }] } }, leg, now });
  ok('Latin-1 text declares UNOC; anything else UNOW (UTF-8)', built.ok && built.text.includes('UNB+UNOC:3+') && greek.ok && greek.text.includes('UNB+UNOW:4+') && greek.ok && el(readEdifact(greek.text).messages[0].segs.find((x) => tag(x) === 'FTX')!, 4) === 'Αντλίες');
}
const odd = buildIftmin({ sender: '4PLOS', shipment, leg: { ...leg, details: { equipment: '45RF' } }, now });
ok('unknown equipment is not written, with the reason', !odd.ok && /45RF/.test(odd.reason));

// ---- what gets written ----
function store() {
  const files = new Map<string, string>();
  const events: KernelEvent[] = [];
  const s: OutboxStore = {
    put: async (p, t) => void files.set(p, t),
    insertEvents: async (_t, evs) => void events.push(...evs),
  };
  return { s, files, events };
}
const base = [f.created, booked()];
{
  const { s, files, events } = store();
  const r = await writeBookings(s, 'team-1', '4PLOS', base, ships(base), now);
  const oceanLegs = f.plan.legs.filter((l) => l.mode === 'ocean').length;
  ok('a live booking by a person: one file per ocean leg in the outbox', r.written.length === oceanLegs && files.size === oceanLegs && [...files.keys()].every((p) => p.startsWith(`team-1/outbox/4PL-2612-0042-${f.id}-leg`) && p.endsWith('.iftmin.edi')), [...files.keys()].join(' '));
  ok('each recorded as BOOKING_MESSAGE_WRITTEN, live, with a fixed id', events.length === oceanLegs && events.every((e) => e.type === 'BOOKING_MESSAGE_WRITTEN' && e.ws === 'live') && events[0].id === messageEventId(f.id, leg.seq));
  const again = store();
  const r2 = await writeBookings(again.s, 'team-1', '4PLOS', [...base, ...events], ships([...base, ...events]), now + 15 * 60_000);
  ok('the next run writes nothing again', r2.written.length === 0 && again.files.size === 0);
  // the load shows the message once its plan is known
  const planned = { id: 'evt_manual_L1_PLANNED', aggregateId: 'L1', shipmentId: 'L1', type: 'LOAD_PLANNED', load: { id: 'L1', ref: 'LD-2612-0007', clientId: f.plan.clientId, orderIds: [], laneId: f.lane, equipment: { mode: 'ocean', type: '40HC', count: 2, utilVol: 0, utilWt: 0, label: '2 × 40HC' }, startAt: now + 3 * D, simulated: false, autopilot: false }, occurredAt: now - 2 * D, recordedAt: now - 2 * D, source: 'manual', actor: 'user-3f2a', ws: 'live' } as KernelEvent;
  const all = [planned, ...base, ...events];
  const l1 = projectOrders(all, ships(all), now).loads.get('L1');
  ok('the load lists its booking messages', l1?.messages?.length === oceanLegs && l1.messages[0].path === (events[0] as Extract<KernelEvent, { type: 'BOOKING_MESSAGE_WRITTEN' }>).path, JSON.stringify(l1?.messages));
}
for (const [name, evs, at] of [
  ['the system (autopilot) booking', [f.created, booked({ actor: 'system', source: 'system' })], now],
  ['an agent booking', [f.created, booked({ actor: 'agent:ops' })], now],
  ['a sandbox booking', [{ ...f.created, ws: undefined } as KernelEvent, booked({ ws: undefined })], now],
  ['a booking older than 14 days', base, now - 60_000 + BOOKING_WINDOW_MS + 1],
] as [string, KernelEvent[], number][]) {
  const { s, files } = store();
  const r = await writeBookings(s, 'team-1', '4PLOS', evs, ships(evs), at);
  ok(`nothing for ${name}`, r.written.length === 0 && files.size === 0);
}
{
  const departed = { id: 'evt_x_dep', aggregateId: f.id, shipmentId: f.id, type: 'MILESTONE', classifier: 'ACT', code: leg.milestones[0].code, legSeq: leg.seq, at: now - 3600_000, locationId: leg.milestones[0].locationId, occurredAt: now - 3600_000, recordedAt: now - 3600_000, source: 'manual', actor: 'user-3f2a', ws: 'live' } as KernelEvent;
  const evs = [...base, departed];
  const { s } = store();
  const r = await writeBookings(s, 'team-1', '4PLOS', evs, ships(evs), now);
  ok('nothing for a leg already under way', !r.written.some((e) => (e as { legSeq: number }).legSeq === leg.seq));
}

// ---- in the worker ----
{
  const docs = base.map((e) => ({ id: e.id, data: { kind: 'event', event: e } }));
  const inserted: KernelEvent[] = [];
  const ws: WorkerStore = {
    teams: async () => ['team-1'],
    docs: async (_t: string, c: string) => (c === 'events' ? docs : []),
    insertEvents: async (_t: string, evs: KernelEvent[]) => void inserted.push(...evs),
    recordRun: async () => {},
  } as unknown as WorkerStore;
  const { s, files } = store();
  const row = await runTeam(ws, 'team-1', null, { now, outbox: { store: s, sender: '4PLOS' } });
  ok('the worker writes the booking messages and counts them', row.status === 'ok' && (row.booking_messages ?? 0) === files.size && files.size > 0, `${row.status} ${row.detail ?? ''} ${row.booking_messages}`);
  const off = await runTeam(ws, 'team-1', null, { now });
  ok('without our interchange id the worker writes none', off.booking_messages === undefined);
}

done();
