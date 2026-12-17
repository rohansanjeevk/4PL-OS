// Carrier and supplier onboarding (#130): documents with expiry, the warning, the block and its lift, the
// autopilot passing over a blocked carrier, the checklist, and supplier performance with ranges.
import { ok, done } from './_ok';
import { projectOnboarding, carrierBlock, blockedCarriers, checklist, progress, supplierPerf, sampleDocs, carrierSubject, supplierSubject, supplierKey, blockText, WARN_D, MAX_LIFT_D } from '../../src/kernel/onboarding';
import { buildEquipment, nextToTender, rankLeg } from '../../src/kernel/orders';
import { allows } from '../../src/kernel/roles';

const D = 864e5;
const H = 36e5;
const now = Date.UTC(2026, 11, 17, 12);
let t = now - 100 * D;
const E = (x: any, at?: number) => ({ id: 'e' + t, aggregateId: '_partner', shipmentId: '_partner', occurredAt: at ?? t, recordedAt: at ?? t++, source: 'manual', actor: 'u', ...x }) as any;
const doc = (partyId: string, id: string, kind: string, days: number, name = 'Carrier liability insurance') => E({ type: 'PARTNER_DOC_SET', subject: carrierSubject(partyId), doc: { id, kind, name, expiresAt: now + days * D } });

// ---- documents ----
let o = projectOnboarding([doc('MAEU', 'ins', 'insurance', 200), doc('MAEU', 'lic', 'licence', WARN_D - 5, 'Operating licence'), doc('DLV', 'ins', 'insurance', -3)], now);
const maeu = o.partners.get(carrierSubject('MAEU'))!;
ok('a document is valid, expiring within 30 days, or expired', maeu.docs.map((d) => d.state).join() === 'expiring,valid' && maeu.docs[0].days === WARN_D - 5 && o.partners.get(carrierSubject('DLV'))!.docs[0].state === 'expired');
ok('setting a document again replaces it; removing it takes it off the file', projectOnboarding([doc('DLV', 'ins', 'insurance', -3), doc('DLV', 'ins', 'insurance', 300)], now).partners.get(carrierSubject('DLV'))!.docs[0].state === 'valid' && projectOnboarding([doc('DLV', 'ins', 'insurance', -3), E({ type: 'PARTNER_DOC_REMOVED', subject: carrierSubject('DLV'), docId: 'ins' })], now).partners.get(carrierSubject('DLV'))!.docs.length === 0);
ok('a document with no name, an unknown kind or no date is ignored', projectOnboarding([doc('X', 'a', 'insurance', 5, ' '), doc('X', 'b', 'passport', 5), E({ type: 'PARTNER_DOC_SET', subject: 'carrier:X', doc: { id: 'c', kind: 'licence', name: 'L' } })], now).partners.size === 0);

// ---- the block ----
const b = carrierBlock(o, 'DLV', now)!;
ok('an expired document blocks the carrier, with the reason', !!b && !b.lifted && /Carrier liability insurance expired on 2026-12-14/.test(b.why) && /cannot be booked/.test(blockText('Delhivery', b)));
ok('an expiring document only warns, and a carrier with nothing on file is not blocked', carrierBlock(o, 'MAEU', now) === null && carrierBlock(o, 'NOPE', now) === null);
ok('the blocked set holds only carriers with a lapsed document', [...blockedCarriers(o, now).keys()].join() === 'DLV');
ok('the same documents a week earlier block nobody', blockedCarriers(projectOnboarding([doc('DLV', 'ins', 'insurance', -3)], now - 7 * D), now - 7 * D).size === 0);

// ---- lifting it ----
const lift = (until: number, at: number, reason = 'Renewal in the post, broker confirmed cover') => E({ type: 'CARRIER_BLOCK_LIFTED', partyId: 'DLV', reason, until }, at);
const base = [doc('DLV', 'ins', 'insurance', -3)];
o = projectOnboarding([...base, lift(now + 10 * D, now - D)], now);
ok('an admin lifts the block with a reason, until a date', carrierBlock(o, 'DLV', now)!.lifted!.until === now + 10 * D && blockedCarriers(o, now).size === 0 && carrierBlock(o, 'DLV', now)!.lifted!.by === 'u');
ok('the lift ends on its date', blockedCarriers(projectOnboarding([...base, lift(now + 10 * D, now - D)], now + 11 * D), now + 11 * D).has('DLV'));
ok(`a lift lasts at most ${MAX_LIFT_D} days from when it was given`, carrierBlock(projectOnboarding([...base, lift(now + 400 * D, now - D)], now), 'DLV', now)!.lifted!.until === now - D + MAX_LIFT_D * D);
ok('a lift with no reason does nothing', blockedCarriers(projectOnboarding([...base, lift(now + 10 * D, now - D, '  ')], now), now).has('DLV'));
const later = [...base, lift(now + 20 * D, now - D), doc('DLV', 'lic', 'licence', 2, 'Operating licence')];
ok('a further document expiring after the lift was given ends it', !blockedCarriers(projectOnboarding(later, now), now).has('DLV') && blockedCarriers(projectOnboarding(later, now + 3 * D), now + 3 * D).has('DLV'));
ok('renewing the document clears the block', carrierBlock(projectOnboarding([...base, doc('DLV', 'ins', 'insurance', 365)], now), 'DLV', now) === null);
ok('only an admin can lift a block; anyone who can write can record a document', !allows('contributor', 'CARRIER_BLOCK_LIFTED') && allows('admin', 'CARRIER_BLOCK_LIFTED') && allows('contributor', 'PARTNER_DOC_SET'));

// ---- the autopilot passes over a blocked carrier ----
const load: any = { id: 'L1', laneId: 'IMP_OCEAN_CN', weightKg: 9000, volumeCbm: 30, equipment: buildEquipment('IMP_OCEAN_CN', 9000, 30), legs: [{ seq: 1, tenders: [] }] };
const ranked = rankLeg(load, 1, load.weightKg, load.volumeCbm, new Map());
ok('the leg has several carriers to rank', ranked.length >= 2, String(ranked.length));
const first = ranked[0].partyId;
ok('with nobody blocked the best-ranked carrier is next', nextToTender(load, 1, new Map())!.partyId === first);
ok('a blocked carrier is passed over for the next one', nextToTender(load, 1, new Map(), new Set([first]))!.partyId === ranked[1].partyId);
ok('with every carrier blocked nobody is tendered', nextToTender(load, 1, new Map(), new Set(ranked.map((r) => r.partyId))) === undefined);

// ---- the checklist ----
o = projectOnboarding([doc('MAEU', 'ins', 'insurance', 200), doc('DLV', 'ins', 'insurance', -3), E({ type: 'PARTNER_STEP_SET', subject: carrierSubject('MAEU'), step: 'bank', done: true }), E({ type: 'PARTNER_STEP_SET', subject: carrierSubject('MAEU'), step: 'feed', done: true }), E({ type: 'PARTNER_STEP_SET', subject: carrierSubject('MAEU'), step: 'feed', done: false })], now);
let items = checklist(o, carrierSubject('MAEU'), true);
ok('a carrier checklist reads documents and the rate card from the records, and takes ticks for the rest', items.length === 6 && items.find((i) => i.id === 'doc:insurance')!.done && items.find((i) => i.id === 'doc:licence')!.note === 'not on file' && items.find((i) => i.id === 'card')!.done && items.find((i) => i.id === 'bank')!.done && !items.find((i) => i.id === 'feed')!.done);
ok('progress counts what is done', progress(items).done === 3 && progress(items).of === 6 && !progress(items).complete);
ok('an expired document does not count as in date', checklist(o, carrierSubject('DLV'))[0].note === 'expired' && !checklist(o, carrierSubject('DLV'))[0].done && !checklist(o, carrierSubject('DLV'))[2].done);
const sup = supplierSubject(supplierKey('KES', 'CNSHA'));
ok('a supplier has its own checklist, and can be named', checklist(projectOnboarding([], now), sup).length === 4 && projectOnboarding([E({ type: 'SUPPLIER_NAMED', key: 'KES|CNSHA', name: 'Shanghai Home Electric' })], now).names.get('KES|CNSHA') === 'Shanghai Home Electric');

// ---- supplier performance ----
const ship = (id: string, clientId: string, origin: string, lateH: number, lines: [string, number, number | null][], deliveredDaysAgo = 5): any => ({
  id,
  plan: { ref: id, clientId, origin, destination: 'BHW', lines: lines.map(([sku, qty]) => ({ sku, description: sku, qty, needBy: now })) },
  actualDelivery: now - deliveredDaysAgo * D,
  plannedEta: now - deliveredDaysAgo * D,
  legs: [{ seq: 1, mode: 'ocean', from: origin, to: 'INNSA', milestones: [{ plannedAt: now - 30 * D, act: now - 30 * D + lateH * H }] }],
  events: lines.some((l) => l[2] != null) ? [{ type: 'LINES_RECEIVED', recordedAt: now - deliveredDaysAgo * D + H, lines: lines.filter((l) => l[2] != null).map(([sku, , got]) => ({ sku, qty: got })) }] : [],
});
const ships = [
  ship('a', 'KES', 'CNSHA', 2, [['x', 100, 100], ['y', 50, 40]]),
  ship('b', 'KES', 'CNSHA', 30, [['x', 100, 100]]),
  ship('c', 'KES', 'CNSHA', 0, [['x', 10, null]]),
  ship('d', 'VEL', 'CNSHA', 0, [['z', 5, 5]]),
  ship('e', 'KES', 'CNSHA', 0, [['x', 9, 9]], 200),
  { ...ship('f', 'KES', 'CNSHA', 0, []), plan: { ref: 'f', clientId: 'KES', origin: 'CNSHA', destination: 'BHW' } },
];
const perf = supplierPerf(ships, now - 90 * D, now + D);
const kes = perf.find((p) => p.key === 'KES|CNSHA')!;
ok('suppliers are grouped by client and origin, over deliveries in the period that carry order lines', perf.length === 2 && kes.shipments === 3 && perf.find((p) => p.key === 'VEL|CNSHA')!.shipments === 1);
ok("handed over on time is the first step within the mode's allowance, with its range", kes.handedOver.k === 2 && kes.handedOver.n === 3 && kes.handedOver.lo < 2 / 3 && kes.handedOver.hi > 2 / 3);
ok('in full counts only lines with a receipt recorded, and the units short', kes.lines === 4 && kes.inFull.n === 3 && kes.inFull.k === 2 && kes.shortUnits === 10);
ok('with no shipments there is no supplier to show', supplierPerf([], 0, now).length === 0);

// ---- sample documents ----
const ids = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
const sample = sampleDocs(ids, now, ['C'], ['F']);
const so = projectOnboarding(sample.map((e) => E(e, now)), now);
ok('sample documents say they are sample, and leave one carrier lapsed and one expiring', sample.every((e: any) => e.sample) && so.hasSample && blockedCarriers(so, now).size === 1 && [...so.partners.values()].filter((p) => p.docs.some((d) => d.state === 'expiring')).length === 1);
ok('the same carriers give the same sample', JSON.stringify(sampleDocs([...ids].reverse(), now, ['C'], ['F'])) === JSON.stringify(sample) && blockedCarriers(projectOnboarding(sampleDocs(ids, now).map((e) => E(e, now)), now), now).size === 0);
done();
