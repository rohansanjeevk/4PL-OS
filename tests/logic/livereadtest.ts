// Reading a team's live workspace on a server (server/read/live.ts): only live events, and the kernel's
// team settings are put back to the defaults after every read.
import { ok, done } from './_ok';
import { withLiveTeam } from '../../server/read/live';
import { makePlan, creationEvent } from '../../src/kernel/sim';
import { CLIENT, CLIENTS } from '../../src/kernel/ref';
import { MODE_SLA } from '../../src/kernel/sla';
import type { KernelEvent } from '../../src/kernel/types';
import type { RawDoc } from '../../src/kernel/store';

const now = Date.UTC(2026, 11, 16, 6);
const live = (e: KernelEvent): KernelEvent => ({ ...e, ws: 'live' }) as KernelEvent;
const a = makePlan(1, 42, now), b = makePlan(2, 42, now), c = makePlan(3, 42, now);
const base = { occurredAt: now, recordedAt: now, source: 'manual', actor: 'u' };
const clientEv = live({ ...base, id: 'ref1', aggregateId: 'ref', shipmentId: 'ref', type: 'REF_CLIENT_SET', client: { ...CLIENTS[0], id: 'ACME', name: 'Acme Foods' } } as unknown as KernelEvent);
const roadDefault = MODE_SLA.road.silenceH as number;
const slaEv = live({ ...base, id: 'sla1', aggregateId: 'sla', shipmentId: 'sla', type: 'SLA_SET', scope: 'mode', key: 'road', values: { silenceH: roadDefault + 5 } } as unknown as KernelEvent);
const moduleEv = { ...base, id: 'mod1', aggregateId: 'm', shipmentId: 'm', type: 'MODULE_PROMOTED' } as unknown as KernelEvent;
const docs: RawDoc[] = [
  { id: 'd1', data: { kind: 'batch', events: [live(creationEvent(a.id, a.plan, a.createdAt)), live(creationEvent(b.id, b.plan, b.createdAt))] } },
  { id: 'd2', data: { kind: 'event', event: creationEvent(c.id, c.plan, c.createdAt) } }, // sandbox
  { id: 'd3', data: { kind: 'batch', events: [clientEv, slaEv, moduleEv] } },
];
const sampleIds = CLIENTS.map((x) => x.id).sort().join();

const seen = withLiveTeam(docs, now, (t) => ({
  ids: [...t.shipments.keys()].sort(),
  types: t.events.map((e) => e.type),
  acme: !!CLIENT.ACME,
  listed: CLIENTS.map((x) => x.id),
  silence: MODE_SLA.road.silenceH,
}));
ok('only live shipments are read', seen.ids.join() === [a.id, b.id].sort().join(), seen.ids.join());
ok('a sandbox shipment never appears', !seen.ids.includes(c.id));
ok('Evolution module events are left out', !seen.types.includes('MODULE_PROMOTED'));
ok('the team’s own client is known while reading', seen.acme);
ok('a live read lists only the team’s own clients', seen.listed.join() === 'ACME', seen.listed.join());
ok('the team’s SLA change applies while reading', seen.silence === roadDefault + 5);
ok('afterwards the team’s client is gone', !CLIENT.ACME);
ok('afterwards the sample clients are listed again', CLIENTS.map((x) => x.id).sort().join() === sampleIds);
ok('afterwards the SLA is the default again', MODE_SLA.road.silenceH === roadDefault);

let refused = false;
try {
  withLiveTeam(docs, now, async () => 1);
} catch {
  refused = true;
}
ok('an async reader is refused', refused);
ok('and the settings are still put back', !CLIENT.ACME && MODE_SLA.road.silenceH === roadDefault);

// one team's settings never show in the next team's read
const other = withLiveTeam([{ id: 'x', data: { kind: 'event', event: live(creationEvent(b.id, b.plan, b.createdAt)) } }], now, () => ({ acme: !!CLIENT.ACME, silence: MODE_SLA.road.silenceH }));
ok('a second team does not see the first team’s settings', !other.acme && other.silence === roadDefault);
done();
