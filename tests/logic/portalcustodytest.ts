// The item custody download for a client portal user (#427): only a portal user, only for their own client's live
// shipment, only their own order lines; the file is the client-safe record with no money, notes, people, device ids
// or file paths; another client's shipment reads as not found; a broken history is refused. No network.
import { ok, done } from './_ok';
import { makeSeal } from '../../src/kernel/chain';
import { custodyFor, type CustodyStore } from '../../server/custody/custody';
import { handleCustody } from '../../server/custody/edge';
import type { RawDoc } from '../../src/kernel/store';
import type { KernelEvent, MilestoneCode, ShipmentPlan } from '../../src/kernel/types';

const TEAM = '11111111-2222-3333-4444-555555555555';
const now = 100_000;
const base = (n: number, sid = 'S1') => ({ id: `${sid}-e${n}`, shipmentId: sid, aggregateId: sid, actor: 'priya@team', source: 'manual' as const, recordedAt: n, occurredAt: n, ws: 'live' as const });
const plan = (ref: string, clientId: string, lines?: ShipmentPlan['lines']): ShipmentPlan => ({
  ref, clientId, origin: 'BLR', destination: 'INNSA', incoterm: 'DAP', refs: { internal: 'margin 500' }, pieces: 4, weightKg: 1000,
  ...(lines ? { lines } : {}),
  legs: [
    { mode: 'road', partyId: 'A', seq: 1, from: 'BLR', to: 'BOM', details: { revenue: 980 }, milestones: [{ code: 'PICKED_UP', locationId: 'BLR', plannedAt: 20 }, { code: 'DELIVERED', locationId: 'BOM', plannedAt: 40 }] },
  ],
});
const step = (sid: string, code: MilestoneCode, at: number): KernelEvent => ({ ...base(at, sid), type: 'MILESTONE', legSeq: 1, code, at, classifier: 'ACT', locationId: code === 'PICKED_UP' ? 'BLR' : 'BOM', note: 'private note about the driver' }) as KernelEvent;
const s1: KernelEvent[] = [
  { ...base(1), type: 'SHIPMENT_CREATED', plan: plan('REF-1', 'NWA', [{ sku: 'NWA-JKT-L', qty: 3, description: 'jackets, cost INR 400 each', needBy: 150, po: 'PO-77' }]) } as KernelEvent,
  step('S1', 'PICKED_UP', 20),
  step('S1', 'DELIVERED', 40),
  { ...base(45), type: 'SENSOR_READINGS', deviceId: 'tracker-secret-id', provider: 'generic', readings: { t: [25, 30], tempC: [4, 5] } } as KernelEvent,
];
const seal1 = (await makeSeal('S1', s1, null, 1000, 0))!;
const sealEv = { ...base(1000), id: 'S1-seal', type: 'CHAIN_SEALED', seal: seal1, source: 'system' } as KernelEvent;
const s2: KernelEvent[] = [{ ...base(1, 'S2'), type: 'SHIPMENT_CREATED', plan: plan('REF-2', 'KES', [{ sku: 'KES-1', qty: 1, description: 'x', needBy: 1 }]) } as KernelEvent, step('S2', 'PICKED_UP', 20)];
// a consolidated shipment with no lines of its own: orders of two clients booked onto it
const order = (id: string, clientId: string, sku: string): KernelEvent[] => [
  { ...base(2, 'S3'), id: `o-${id}`, aggregateId: id, shipmentId: '_order', type: 'ORDER_CREATED', order: { id, ref: `PO-${id}`, clientId, origin: 'BLR', destination: 'BOM', requiredAt: 500, lines: [{ sku, description: 'd', qty: 2 }], weightKg: 100, pieces: 1, mode: 'road' } } as unknown as KernelEvent,
];
const load: KernelEvent[] = [
  { ...base(3, 'S3'), id: 'l-1', aggregateId: 'L1', shipmentId: '_load', type: 'LOAD_PLANNED', load: { id: 'L1', ref: 'LD-1', clientId: 'NWA', orderIds: ['A', 'B'], laneId: 'BLR-BOM', equipment: 'FTL', startAt: 10, simulated: false, autopilot: false } } as unknown as KernelEvent,
  { ...base(4, 'S3'), id: 'l-2', aggregateId: 'L1', shipmentId: '_load', type: 'LOAD_BOOKED', loadId: 'L1', bookedShipmentId: 'S3' } as unknown as KernelEvent,
];
const s3: KernelEvent[] = [{ ...base(1, 'S3'), type: 'SHIPMENT_CREATED', plan: plan('REF-3', 'NWA') } as KernelEvent];
const docs: RawDoc[] = [...s1, sealEv, ...s2, ...s3, ...order('A', 'NWA', 'MINE-1'), ...order('B', 'KES', 'THEIRS-1'), ...load].map((e) => ({ id: `live_${e.id}`, data: { kind: 'event', event: e } }));

const users: Record<string, string> = { 'tok-nwa': 'u-nwa', 'tok-kes': 'u-kes', 'tok-staff': 'u-staff' };
const clients: Record<string, string> = { 'u-nwa': 'NWA', 'u-kes': 'KES' };
const shipClient: Record<string, string> = { S1: 'NWA', S2: 'KES', S3: 'NWA' };
let read = 0;
const store: CustodyStore = {
  user: async (t) => users[t] ?? null,
  clientOf: async (_team, u) => clients[u] ?? null,
  shipmentClient: async (_team, s) => shipClient[s] ?? null,
  docs: async (_t, c) => (read++, c === 'events' ? docs : []),
};
const call = (token: string, q: object) => custodyFor(store, token, q, now);

ok('no sign-in is refused', (await call('', { team: TEAM, shipment: 'S1', line: 1 })).status === 401);
ok('a team member who is not a portal user is sent to the team screen', (await call('tok-staff', { team: TEAM, shipment: 'S1', line: 1 })).status === 403);
read = 0;
const cross = await call('tok-kes', { team: TEAM, shipment: 'S1', line: 1 });
ok("another client's shipment reads as not found, before anything is read", cross.status === 404 && read === 0 && /No shipment with that reference/.test(JSON.stringify(cross.body)));
ok('a shipment that does not exist reads the same', JSON.stringify((await call('tok-nwa', { team: TEAM, shipment: 'NOPE', line: 1 })).body) === JSON.stringify(cross.body));
ok('a malformed team is refused', (await call('tok-nwa', { team: 'x', shipment: 'S1' })).status === 400);

const list = await call('tok-nwa', { team: TEAM, shipment: 'S1' });
ok('the lines are listed', list.status === 200 && JSON.stringify(list.body) === JSON.stringify({ lines: [{ line: 1, sku: 'NWA-JKT-L', po: 'PO-77' }] }), JSON.stringify(list.body));
const r = await call('tok-nwa', { team: TEAM, shipment: 'S1', line: 1 });
const body = r.body as { record: Record<string, unknown>; digest: string };
ok('the record comes back with its digest', r.status === 200 && (body.record as { kind?: string }).kind === '4pl-os/item-custody' && /^[0-9a-f]{64}$/.test(body.digest), JSON.stringify(r.body).slice(0, 300));
const text = JSON.stringify(r.body);
ok('the client file holds no money, notes, people, device ids or descriptions', !/margin|revenue|cost|price|INR|980|private note|priya|tracker-secret|jackets/i.test(text), text.match(/margin|revenue|cost|price|INR|980|private note|priya|tracker-secret|jackets/i)?.[0]);
ok('it holds nothing but the record and its digest', Object.keys(r.body).sort().join() === 'digest,record');
ok('a line number out of range is refused', (await call('tok-nwa', { team: TEAM, shipment: 'S1', line: 2 })).status === 400);

const cons = await call('tok-nwa', { team: TEAM, shipment: 'S3' });
ok("on a shared shipment only the client's own order lines are offered", JSON.stringify(cons.body).includes('MINE-1') && !JSON.stringify(cons.body).includes('THEIRS-1'), JSON.stringify(cons.body));

// a history changed after its seal is not handed out as evidence
const tampered = docs.map((d) => ((d.data.event as KernelEvent).id === 'S1-e40' ? { ...d, data: { kind: 'event', event: { ...(d.data.event as object), at: 39 } } } : d));
const broken = await custodyFor({ ...store, docs: async (_t, c) => (c === 'events' ? tampered : []) }, 'tok-nwa', { team: TEAM, shipment: 'S1', line: 1 }, now);
ok('a broken history is refused', broken.status === 409 && /does not match its seals/.test(JSON.stringify(broken.body)), JSON.stringify(broken.body));

// the function itself
const res = await handleCustody(new Request('http://fn.test/custody', { method: 'POST', headers: { authorization: 'Bearer tok-nwa' }, body: JSON.stringify({ team: TEAM, shipment: 'S1', line: 1 }) }), {}, now, store);
ok('the function answers with the record', res.status === 200 && (await res.json()).digest === body.digest);
ok('the function is not set up without its keys', (await handleCustody(new Request('http://fn.test/custody', { method: 'POST', body: '{}' }), {})).status === 503);
ok('a GET is refused', (await handleCustody(new Request('http://fn.test/custody'), {}, now, store)).status === 405);
done();
