import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { makeSeal } from '../../src/kernel/chain';
import { custodyOf } from '../../src/kernel/custody';
import { project } from '../../src/kernel/projector';
import { linesOf } from '../../src/kernel/stock';
import type { KernelEvent, MilestoneCode, ShipmentPlan } from '../../src/kernel/types';
import { ok, done } from './_ok';

const base = (n: number) => ({
  id: 'e' + n, shipmentId: 'shipment', aggregateId: 'shipment', actor: 'internal-user',
  source: 'manual' as const, recordedAt: n, occurredAt: n,
});
const plan: ShipmentPlan = {
  ref: 'Test-1', clientId: 'NWA', origin: 'BLR', destination: 'INNSA', incoterm: 'DAP',
  refs: { internal: 'margin 500' }, pieces: 4, weightKg: 1000,
  lines: [
    { sku: 'first', qty: 3, description: 'price 400', needBy: 150 },
    { sku: 'NWA-JKT-L', qty: 1, description: 'cost 300', needBy: 150, po: 'ORDER-1 internal cost INR 400' },
  ],
  legs: [
    { mode: 'road', partyId: 'A', seq: 1, from: 'BLR', to: 'BOM', details: { revenue: 980 },
      milestones: [{ code: 'PICKED_UP', locationId: 'BLR', plannedAt: 20 }, { code: 'ARRIVED', locationId: 'BOM', plannedAt: 40 }] },
    { mode: 'road', partyId: 'B', seq: 2, from: 'BOM', to: 'INNSA', details: {},
      milestones: [{ code: 'DEPARTED', locationId: 'BOM', plannedAt: 50 }, { code: 'DELIVERED', locationId: 'INNSA', plannedAt: 70 }] },
  ],
};
const step = (legSeq: number, code: MilestoneCode, at: number, locationId: string): KernelEvent =>
  ({ ...base(at), type: 'MILESTONE', legSeq, code, at, classifier: 'ACT', locationId, note: 'private note' });
const events: KernelEvent[] = [
  { ...base(1), type: 'SHIPMENT_CREATED', plan },
  { ...base(2), type: 'SENSOR_LIMITS_SET', scope: 'shipment', key: 'shipment', limits: { tempMinC: 2, tempMaxC: 8, shockMaxG: 6 } },
  step(1, 'PICKED_UP', 20, 'BLR'), step(1, 'ARRIVED', 40, 'BOM'), step(2, 'DEPARTED', 50, 'BOM'), step(2, 'DELIVERED', 70, 'INNSA'),
  { ...base(80), type: 'SENSOR_READINGS', deviceId: 'tracker-secret', provider: 'sample',
    readings: { t: [10, 25, 29, 75], tempC: [10, 8, 9, 15], shockG: [8, 7, 1, 1] } },
];
const build = async (list: KernelEvent[]) => {
  const shipment = project(list, 100).get('shipment')!;
  return custodyOf(shipment, linesOf(shipment), 1, 100, true);
};
ok('no seal is reported honestly', (await build(events)).client.record.history.status === 'unsealed');
const seal = (await makeSeal('shipment', events, null, 81, 0))!;
events.push({ ...base(81), type: 'CHAIN_SEALED', seal });
events.push({ ...base(82), type: 'POD_CAPTURED', legSeq: 2, captureId: 'capture', signedBy: 'receiver-name',
  capturedAt: 70, receivedAt: 82, photo: { path: 'private-file', sha256: 'abc' }, signature: { path: 'private-file', sha256: 'def' }, milestone: 'known' });
const { client, audit } = await build(events);
const { item, legs, history } = client.record;
ok('only the selected line', item.sku === 'NWA-JKT-L' && item.line === 2 && item.quantity === 1 && !JSON.stringify(client).includes('first'));
ok('removes annotated order references from client copy', !item.purchaseOrder && client.record.simulated);
ok('both assigned carriers with actual start and end', legs.length === 2 && legs[0].assignedCarrier === 'A' && legs[0].from === 20 && legs[1].until === 70);
ok('unknown handover remains a gap', legs[0].gaps.includes('No handover proof') && !legs[0].handovers.length);
ok('late proof carries unsealed link', history.covered === 7 && history.unsealed === 1 && !legs[1].handovers[0].link.sealed);
ok('readings outside the journey excluded', legs[0].samples.length === 2 && legs[1].gaps.includes('No temperature readings'));
ok('at the temperature limit, above shock limit', legs[0].samples[0].temperature === 'within' && legs[0].samples[0].shock === 'outside');
ok('above temperature limit', legs[0].samples[1].temperature === 'outside' && legs[0].samples[1].link.sealed);
ok('each leg carries an estimate and range', legs.every(l => l.co2eKg && l.co2eKg.lo < l.co2eKg.kg && l.co2eKg.kg < l.co2eKg.hi));
ok('client copy has no money, free text, raw events or private details', !/margin|cost|price|revenue|private|receiver-name|tracker-secret|internal-user|"events"/i.test(JSON.stringify(client)));
ok('changed event blocks a sealed record', await build(events.map(e => e.id === 'e20' ? { ...e, actor: 'changed' } : e)).then(() => false, () => true));
const dir = mkdtempSync(join(tmpdir(), 'custody-'));
try {
  const verify = (copy: unknown, bundle: unknown = audit) => {
    const files = [join(dir, 'audit.json'), join(dir, 'client.json')];
    writeFileSync(files[0], JSON.stringify(bundle));
    writeFileSync(files[1], JSON.stringify(copy));
    return spawnSync(process.execPath, ['tools/verify-log.mjs', ...files]).status;
  };
  ok('standalone verifier accepts exact client copy and audit proof', verify(client) === 0);
  ok('changed quantity fails verification', verify({ ...client, record: { ...client.record, item: { ...item, quantity: 999 } } }) === 1);
  ok('missing client record fails verification', verify({}) === 1);
  ok('missing audit record fails verification', verify(client, { ...audit, shipments: [{ ...audit.shipments[0], custody: undefined }] }) === 1);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
done();
