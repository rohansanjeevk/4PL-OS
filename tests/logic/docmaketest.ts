// Documents made from a shipment (#389, kernel/docmake.ts): the field mapping for each of the four documents, the
// missing fields listed rather than guessed (rule 7), the simulated note on practice data (rule 8), the team's own
// details from settings, and the record of what was made.
import { ok, done } from './_ok';
import { makePlan, creationEvent } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { makeDocument, projectDocMake, MADE_LABEL, type DocContext, type MadeKind } from '../../src/kernel/docmake';
import { CLIENT, LOC, PARTY } from '../../src/kernel/ref';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 19, 6);
const shipOf = (i: number): ShipmentState => {
  const p = makePlan(i, 71, now - 3 * 864e5);
  return project([creationEvent(p.id, p.plan, now - 3 * 864e5)], now).get(p.id)!;
};
const ctx = (over: Partial<DocContext> = {}): DocContext => ({
  team: { name: 'Example Logistics Pvt Ltd', address: 'Andheri East, Mumbai 400059', gstin: '27AAACE1234F1Z5', pan: 'AAACE1234F', phone: '', email: '' },
  clientName: (id) => CLIENT[id]?.name,
  partyName: (id) => PARTY[id]?.name,
  place: (id) => (LOC[id] ? { name: LOC[id].name, code: LOC[id].code, country: LOC[id].country } : undefined),
  orderLines: [],
  now,
  version: 1,
  ...over,
});
const row = (d: ReturnType<typeof makeDocument>, label: string) => [...d.from, ...d.to, ...d.rows, ...d.totals].find((r) => r.label === label);

// find a shipment with a road leg and one with an ocean leg
const ships = Array.from({ length: 60 }, (_, i) => shipOf(i));
const road = ships.find((s) => s.plan.legs.some((l) => l.mode === 'road'))!;
const sea = ships.find((s) => s.plan.legs.some((l) => l.mode === 'ocean'))!;
ok('found a road and an ocean shipment', !!road && !!sea);

// every kind builds, numbered by the OS, with a title and the simulated note
for (const kind of Object.keys(MADE_LABEL) as MadeKind[]) {
  const d = makeDocument(kind, sea, ctx({ version: 2 }), true);
  ok(`${kind}: title`, d.title === MADE_LABEL[kind]);
  ok(`${kind}: number carries the reference and version`, d.number.includes(sea.plan.ref) && d.number.endsWith('-2'), d.number);
  ok(`${kind}: says simulated`, /simulated/.test(d.foot));
  ok(`${kind}: live data does not say simulated`, !/simulated/.test(makeDocument(kind, sea, ctx(), false).foot));
  ok(`${kind}: every blank is listed`, [...d.from, ...d.to, ...d.rows, ...d.totals].filter((r) => r.value == null).every((r) => d.missing.includes(r.label)));
  ok(`${kind}: nothing listed is filled`, d.missing.every((m) => m === 'Goods lines' || m === 'Weight and volume per line' || row(d, m)?.value == null), d.missing.join(', '));
}

// lorry receipt: the road leg's carrier, vehicle and LR; the client as consignor; weight from the plan
const roadLeg = road.plan.legs.find((l) => l.mode === 'road')!;
const lr = makeDocument('LR', road, ctx(), true);
ok('LR: carrier from the road leg', row(lr, 'Carrier')?.value === PARTY[roadLeg.partyId]?.name);
ok('LR: consignor is the client', row(lr, 'Consignor')?.value === CLIENT[road.plan.clientId]?.name);
ok('LR: vehicle as held, or blank', row(lr, 'Vehicle number')?.value === (roadLeg.details.vehicle ?? null));
ok('LR: freight terms are never guessed', row(lr, 'Freight terms')?.value === null && lr.missing.includes('Freight terms'));
ok('LR: weight from the plan', road.plan.weightKg ? row(lr, 'Actual weight')?.value?.endsWith('kg') === true : row(lr, 'Actual weight')?.value === null);
ok('LR: team GSTIN printed', row(lr, 'GSTIN')?.value === '27AAACE1234F1Z5');

// a missing team detail is blank and listed
const noTeam = makeDocument('CHALLAN', road, ctx({ team: { name: '', address: '', gstin: '', pan: '', phone: '', email: '' } }), true);
ok('challan: no team GSTIN is listed', noTeam.missing.includes('GSTIN of supplier'));
ok('challan: challan number is the OS number', row(noTeam, 'Challan number')?.value === noTeam.number);

// shipping instructions: the ocean leg's vessel and the bill references, or blank
const oceanLeg = sea.plan.legs.find((l) => l.mode === 'ocean')!;
const si = makeDocument('SI', sea, ctx(), true);
ok('SI: port of loading from the ocean leg', row(si, 'Port of loading')?.value?.includes(LOC[oceanLeg.from].code) === true, row(si, 'Port of loading')?.value ?? '');
ok('SI: vessel as held, or blank', oceanLeg.details.vessel ? row(si, 'Vessel and voyage')?.value?.startsWith(String(oceanLeg.details.vessel)) === true : si.missing.includes('Vessel and voyage'));
ok('SI: MBL as held, or blank', row(si, 'Booking (MBL)')?.value === (sea.plan.refs.MBL ?? null));
ok('SI: HS codes listed as missing', si.missing.includes('HS codes'));

// a shipment with no vessel on record: nothing is invented
const bare: ShipmentState = { ...sea, plan: { ...sea.plan, refs: {}, legs: sea.plan.legs.map((l) => ({ ...l, details: {} })) } };
const siBare = makeDocument('SI', bare, ctx(), false);
ok('SI bare: vessel blank and listed', row(siBare, 'Vessel and voyage')?.value === null && siBare.missing.includes('Vessel and voyage'));
ok('SI bare: container blank', row(siBare, 'Container')?.value === null);

// packing list: weights and volumes from the order lines when held
const lines = sea.plan.lines ?? [];
if (lines.length) {
  const pl0 = makeDocument('PACKING', sea, ctx(), true);
  ok('packing: without order lines, weights per line are missing', pl0.missing.includes('Weight and volume per line'));
  const orderLines = lines.map((l, i) => ({ sku: l.sku, description: l.description, qty: l.qty, weightKg: 100 + i, volumeCbm: 1.5, po: l.po }) as DocContext['orderLines'][number]);
  const pl = makeDocument('PACKING', sea, ctx({ orderLines }), true);
  ok('packing: weights from the order lines', pl.table!.rows[0][3] === '100 kg', String(pl.table!.rows[0][3]));
  ok('packing: line weights add up', row(pl, 'Weight of the lines')?.value === `${lines.reduce((a, _, i) => a + 100 + i, 0).toLocaleString('en-IN')} kg`);
  ok('packing: no weight gap listed', !pl.missing.includes('Weight and volume per line'));
} else {
  ok('packing: no lines is listed', makeDocument('PACKING', sea, ctx(), true).missing.includes('Goods lines'));
}

// the record: team details and documents made, one per kind and version
const ev = (type: string, body: Record<string, unknown>, t: number, id: string) => ({ id, aggregateId: '_x', shipmentId: '_docs', type, ...body, occurredAt: t, recordedAt: t, source: 'manual', actor: 'u1' }) as unknown as KernelEvent;
const dm = projectDocMake([
  ev('TEAM_DETAILS_SET', { details: { name: ' Example ', address: 'A', gstin: '27aaace1234f1z5', pan: 'aaace1234f', phone: '', email: '' } }, 1, 'e1'),
  ev('DOCUMENT_GENERATED', { forShipment: sea.id, kind: 'SI', version: 1, number: 'SI-x-1', missing: ['HS codes'] }, 2, 'e2'),
  ev('DOCUMENT_GENERATED', { forShipment: sea.id, kind: 'SI', version: 1, number: 'SI-x-1', missing: [] }, 3, 'e3'),
  ev('DOCUMENT_GENERATED', { forShipment: sea.id, kind: 'LR', version: 1, number: 'LR-x-1', missing: [] }, 4, 'e4'),
  ev('DOCUMENT_GENERATED', { forShipment: sea.id, kind: 'BOGUS', version: 1, number: 'x', missing: [] }, 5, 'e5'),
]);
ok('team details trimmed and upper-cased', dm.team.name === 'Example' && dm.team.gstin === '27AAACE1234F1Z5' && dm.team.pan === 'AAACE1234F');
ok('a repeated version is kept once', dm.made.get(sea.id)!.filter((d) => d.kind === 'SI').length === 1);
ok('an unknown kind is ignored', dm.made.get(sea.id)!.length === 2);
ok('missing fields kept on the record', dm.made.get(sea.id)![0].missing[0] === 'HS codes');

done();
