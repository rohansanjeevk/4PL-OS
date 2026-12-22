// Sample driver photos (#954): only in the sandbox and only on a practice shipment. They are ordinary POD_CAPTURED
// events from source 'sim' under `sample/`, both on one leg, so they sit side by side, are judged for damage like any
// capture, and both reach a damage claim's evidence. No pickup or delivery time comes from them.
import { ok, done } from './_ok';
import { makePlan, creationEvent } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { capturesByLeg, podCaptures } from '../../src/kernel/podlink';
import { damageError, photoEvidence } from '../../src/kernel/damage';
import { evidenceFor } from '../../src/kernel/claims';
import { isPracticeShipment, isSamplePhoto, sampleLeg, samplePhotoEvents, samplePhotoUrl, SAMPLE_DRIVER } from '../../src/kernel/samplephotos';
import type { KernelEvent, ShipmentPlan } from '../../src/kernel/types';

const H = 3600_000;
const now = Date.UTC(2026, 11, 22, 9);
const plan: ShipmentPlan = JSON.parse(JSON.stringify(makePlan(0, 71, now - 2 * 24 * H).plan));
const practice = project([creationEvent('SSAMPLE1', { ...plan, ref: '4PL-SMP-1' }, now - 2 * 24 * H)], now).get('SSAMPLE1')!;
const live = project([{ ...creationEvent('SLIVE1', { ...plan, ref: '4PL-LIVE-1' }, now - 2 * 24 * H), ws: 'live' } as KernelEvent], now).get('SLIVE1')!;

ok('a sandbox shipment is practice, a live one is not', isPracticeShipment(practice) && !isPracticeShipment(live));
ok('nothing outside the sandbox', samplePhotoEvents({ canSimulate: false, ship: practice, now }).length === 0);
ok('nothing for a live shipment, even in the sandbox', samplePhotoEvents({ canSimulate: true, ship: live, now }).length === 0);

const evs = samplePhotoEvents({ canSimulate: true, ship: practice, now });
const caps = evs.filter((e): e is Extract<KernelEvent, { type: 'POD_CAPTURED' }> => e.type === 'POD_CAPTURED');
ok('a pickup and a delivery capture', evs.length === 2 && caps.length === 2 && caps[0].stage === 'pickup' && caps[1].stage === undefined);
ok('both on one leg', caps[0].legSeq === caps[1].legSeq && caps[0].legSeq === sampleLeg(practice));
ok('from the simulator, by a driver named as simulated', evs.every((e) => e.source === 'sim' && e.actor === SAMPLE_DRIVER && !e.ws));
ok('sample paths, never a live storage path', caps.every((c) => isSamplePhoto(c.photo.path) && isSamplePhoto(c.signature.path)) && !isSamplePhoto('00000000-0000-4000-8000-000000000001/S1/1/cap-photo.jpg'));
ok('no pickup or delivery time is recorded from them', caps.every((c) => c.milestone === 'known'));
ok('signed by people named as simulated', caps.every((c) => /\(simulated\)$/.test(c.signedBy)));
const again = samplePhotoEvents({ canSimulate: true, ship: practice, now: now + H });
ok('attaching again writes the same ids', again.map((e) => e.id).join() === evs.map((e) => e.id).join());

const sh = project([...practice.events, ...evs], now).get('SSAMPLE1')!;
ok('the shipment projects with both captures', podCaptures(sh).length === 2);
const rows = capturesByLeg(sh);
ok('side by side on one row', rows.length === 1 && !!rows[0].pickup && !!rows[0].delivery);
ok('either can be judged for damage', caps.every((c) => damageError(sh, c.captureId, undefined) === null));
const leg = caps[1].legSeq;
const decided = { id: 'd1', aggregateId: 'SSAMPLE1', shipmentId: 'SSAMPLE1', type: 'DAMAGE_DECIDED', captureId: caps[1].captureId, legSeq: leg, damaged: true, note: 'Corner crushed', occurredAt: now, recordedAt: now, source: 'manual', actor: 'u1' } as KernelEvent;
const judged = project([...sh.events, decided], now).get('SSAMPLE1')!;
const ev = photoEvidence(judged, leg);
ok('the claim evidence has both photos', ev.length === 2 && ev.some((p) => p.stage === 'pickup') && ev.some((p) => p.stage === 'delivery' && /damage confirmed: Corner crushed/.test(p.what)));
ok('and so does a damage claim', evidenceFor(judged, leg, 'damage').filter((e) => /Driver photo/.test(e.what)).length === 2);
ok('the picture says it is simulated', decodeURIComponent(samplePhotoUrl(caps[0].photo.path)).includes('Simulated sample pickup photo') && decodeURIComponent(samplePhotoUrl(caps[1].photo.path)).includes('Simulated sample delivery photo'));
done();
