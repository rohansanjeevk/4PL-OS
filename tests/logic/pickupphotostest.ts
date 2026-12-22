// Pickup photos through the driver link (#827, #187 part 2b): the "pod" function (server/pod/pod.ts) against an
// in-memory store. A pickup link is only for a leg that starts with the pickup; its capture records the pickup
// actual only by the shared matching rule, is kept as POD_CAPTURED with stage 'pickup', and is never proof of
// delivery (no POD_UPLOADED, no POD flag). A link row with no stage is a delivery link, as before the migration. On
// the shipment, the pickup and delivery photos sit side by side, a claim's evidence has both, a dispute pack's proof
// of delivery ignores the pickup, and a person's damage decision works on either.
import { ok, done } from './_ok';
import { makePlan, creationEvent } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { pod, filesOf, stageOfLink, type PodLink, type PodStore } from '../../server/pod/pod';
import { tokenHash } from '../../server/notify/notify';
import { capturesByLeg, deliveryCaptures, legsFor, milestoneNote, pickupLegs, podCaptures, stageOf } from '../../src/kernel/podlink';
import { photoEvidence, projectDamage } from '../../src/kernel/damage';
import type { KernelEvent, ShipmentPlan } from '../../src/kernel/types';
import type { RawDoc } from '../../src/kernel/store';
import type { StagingItem } from '../../src/kernel/intake';

const H = 3600_000;
const now = Date.UTC(2026, 11, 22, 9);
const TEAM = '00000000-0000-4000-8000-000000000001';
// a two-leg import whose last leg is a truck from the port (PICKED_UP, then DELIVERED), and whose first leg is not
const plan: ShipmentPlan = JSON.parse(JSON.stringify(makePlan(0, 71, now - 2 * 24 * H).plan));
const first = plan.legs[0];
const last = plan.legs[plan.legs.length - 1];
const SID = 'SPICK1';
const created = { ...creationEvent(SID, { ...plan, ref: '4PL-PICK-1' }, now - 2 * 24 * H), ws: 'live' } as KernelEvent;

function store(links: PodLink[]) {
  const events: KernelEvent[] = [created];
  const staged: StagingItem[] = [];
  const files = new Map<string, string>();
  const s: PodStore = {
    link: async (h) => links.find((l) => l.token_hash === h) ?? null,
    claim: async (h, captureId, at) => {
      const l = links.find((x) => x.token_hash === h);
      if (!l || Date.parse(l.expires_at) <= Date.parse(at) || (l.used_at && l.capture_id !== captureId)) return false;
      Object.assign(l, { used_at: at, capture_id: captureId });
      return true;
    },
    signUpload: async (path) => {
      files.set(path, `sha-${path.length}`);
      return `https://storage.test/${path}`;
    },
    sha256: async (path) => files.get(path) ?? null,
    docs: async (_t, collection) => (collection === 'events' ? ([{ id: 'live_batch', data: { kind: 'batch', source: 'manual', events: [...events] } }] as RawDoc[]) : []),
    insertEvents: async (_t, evs) => void events.push(...evs),
    insertStaging: async (_t, item) => void staged.push(item),
  };
  return { s, events, staged };
}
const link = async (token: string, leg: number, stage?: 'pickup' | 'delivery'): Promise<PodLink> => ({
  token_hash: await tokenHash(token),
  team_id: TEAM,
  shipment_id: SID,
  leg_seq: leg,
  created_at: new Date(now - 2 * H).toISOString(),
  expires_at: new Date(now + 48 * H).toISOString(),
  capture_id: null,
  used_at: null,
  ...(stage ? { stage } : {}),
});
const T = { pickup: 'pickup-token-aaaaaaaaaaaaaaaaaaaaaa', delivery: 'delivery-token-bbbbbbbbbbbbbbbbbbbb', legacy: 'legacy-token-cccccccccccccccccccccc', wrong: 'wrong-token-dddddddddddddddddddddddd' };

// 0. the fixture is what the test needs
ok('the last leg starts with the pickup and ends in delivery', last.milestones[0].code === 'PICKED_UP' && last.milestones[last.milestones.length - 1].code === 'DELIVERED');
ok('the first leg does not start with the pickup', first.milestones[0].code !== 'PICKED_UP');

const links = [await link(T.pickup, last.seq, 'pickup'), await link(T.delivery, last.seq, 'delivery'), await link(T.legacy, last.seq), await link(T.wrong, first.seq, 'pickup')];
const { s, events, staged } = store(links);
const send = async (t: string, captureId: string, capturedAt: number, name = 'S. Iyer') => {
  const up = await pod(s, t, 'upload', { captureId }, now);
  if (!up.ok || up.state !== 'upload') return up;
  return pod(s, t, 'submit', { captureId, name, capturedAt }, now);
};

// 1. a link row without a stage is a delivery link; the file names carry the stage
ok('a link with no stage reads as delivery', stageOfLink({}) === 'delivery' && stageOfLink({ stage: null }) === 'delivery' && stageOfLink({ stage: 'pickup' }) === 'pickup');
const delivFiles = filesOf({ team_id: TEAM, shipment_id: SID, leg_seq: 2 }, 'cap-0001');
const pickFiles = filesOf({ team_id: TEAM, shipment_id: SID, leg_seq: 2, stage: 'pickup' }, 'cap-0001');
ok('delivery files keep their names', delivFiles.photo === `${TEAM}/${SID}/2/cap-0001-photo.jpg` && delivFiles.signature.endsWith('/cap-0001-signature.png'));
ok('pickup files have the stage in the name, in the team folder', pickFiles.photo === `${TEAM}/${SID}/2/cap-0001-pickup-photo.jpg` && pickFiles.signature.endsWith('-pickup-signature.png'));

// 2. what the driver is shown
const vp = await pod(s, T.pickup, 'view', {}, now);
ok('a pickup link shows the pickup place and planned pickup', vp.ok && vp.state === 'open' && vp.delivery.stage === 'pickup' && vp.delivery.plannedAt === last.milestones[0].plannedAt, JSON.stringify(vp));
const vl = await pod(s, T.legacy, 'view', {}, now);
ok('a link with no stage shows the delivery', vl.ok && vl.state === 'open' && vl.delivery.stage === 'delivery' && vl.delivery.plannedAt === last.milestones[last.milestones.length - 1].plannedAt);
const vw = await pod(s, T.wrong, 'view', {}, now);
ok('a pickup link on a leg that does not start with the pickup is refused', !vw.ok && vw.status === 400 && /not for a pickup/.test(vw.reason));
const uw = await pod(s, T.wrong, 'upload', { captureId: 'cap-wrong-01' }, now);
ok('and gets no upload address', !uw.ok && uw.status === 400);

// 3. a pickup capture: the pickup actual by the shared rule, never proof of delivery
const pickedAt = now - 30 * 60_000;
const rp = await send(T.pickup, 'cap-pick-0001', pickedAt);
ok('the pickup is recorded', rp.ok && rp.state === 'recorded' && rp.milestone === 'recorded', JSON.stringify(rp));
const mine = events.filter((e) => e.source === 'driver');
const ms = mine.find((e) => e.type === 'MILESTONE') as Extract<KernelEvent, { type: 'MILESTONE' }> | undefined;
ok('the pickup milestone is written at the pickup place, live', ms?.code === 'PICKED_UP' && ms.legSeq === last.seq && ms.at === pickedAt && ms.locationId === last.milestones[0].locationId && ms.ws === 'live');
ok('with no proof-of-delivery flag', ms != null && !('pod' in ms));
ok('and no proof of delivery uploaded', !mine.some((e) => e.type === 'POD_UPLOADED'));
const capP = mine.find((e) => e.type === 'POD_CAPTURED') as Extract<KernelEvent, { type: 'POD_CAPTURED' }>;
ok('the capture says it is the pickup', capP?.stage === 'pickup' && capP.signedBy === 'S. Iyer' && capP.photo.path.endsWith('cap-pick-0001-pickup-photo.jpg'));
const again = await send(T.pickup, 'cap-pick-0002', pickedAt);
ok('a second, different pickup capture is refused', !again.ok && again.status === 409 && /pickup photo has already been sent/.test(again.reason));
const n = events.length;
const retry = await pod(s, T.pickup, 'submit', { captureId: 'cap-pick-0001', name: 'S. Iyer', capturedAt: pickedAt }, now + 60_000);
ok('the same capture sent again writes nothing', retry.ok && retry.state === 'recorded' && events.length === n);

// 4. the delivery after it, from a delivery link: as before
const deliveredAt = now - 5 * 60_000;
const rd = await send(T.delivery, 'cap-deliv-0001', deliveredAt, 'R. Mehta');
ok('the delivery is recorded', rd.ok && rd.state === 'recorded' && rd.milestone === 'recorded');
const capD = events.find((e) => e.type === 'POD_CAPTURED' && e.captureId === 'cap-deliv-0001') as Extract<KernelEvent, { type: 'POD_CAPTURED' }>;
ok('a delivery capture carries no stage', capD != null && !('stage' in capD));
ok('and proof of delivery as before', events.some((e) => e.type === 'POD_UPLOADED' && e.actor === capD.actor) && events.some((e) => e.type === 'MILESTONE' && e.code === 'DELIVERED' && e.source === 'driver' && e.pod === true));

// 5. a pickup time in the future goes to a person, labelled as a pickup
const fut = await link('future-token-eeeeeeeeeeeeeeeeeeeeee', last.seq, 'pickup');
const st2 = store([fut]);
const rf = await (async () => {
  await pod(st2.s, 'future-token-eeeeeeeeeeeeeeeeeeeeee', 'upload', { captureId: 'cap-fut-0001' }, now);
  return pod(st2.s, 'future-token-eeeeeeeeeeeeeeeeeeeeee', 'submit', { captureId: 'cap-fut-0001', name: 'S. Iyer', capturedAt: now + 24 * H }, now);
})();
ok('a pickup time a day ahead is queued, not written', rf.ok && rf.state === 'recorded' && rf.milestone === 'queued' && !st2.events.some((e) => e.type === 'MILESTONE' && e.source === 'driver'));
ok('the queue item says pickup', st2.staged.length === 1 && /^Pickup photo from/.test(st2.staged[0].label) && /pickup time needs a person/.test(String((st2.staged[0].raw as { summary?: string }).summary)));
ok('nothing about it marks proof of delivery', st2.staged[0].candidates.every((c) => !c.pod));
ok('captures that matched sent nothing to the queue', staged.length === 0);

// 6. on the shipment
const ships = project(events, now);
const sh = ships.get(SID)!;
ok('the shipment projects with both captures', podCaptures(sh).length === 2);
ok('stageOf reads a capture without a stage as delivery', stageOf(capD) === 'delivery' && stageOf(capP) === 'pickup');
const rows = capturesByLeg(sh);
ok('the leg has its pickup and delivery photo side by side', rows.length === 1 && rows[0].legSeq === last.seq && rows[0].pickup?.captureId === 'cap-pick-0001' && rows[0].delivery?.captureId === 'cap-deliv-0001');
ok('proof of delivery for a dispute pack is the delivery capture only', deliveryCaptures(sh).map((c) => c.captureId).join(',') === 'cap-deliv-0001');
ok('the pickup note speaks of the pickup', /pickup time was recorded/.test(milestoneNote(capP)) && /delivery time was recorded/.test(milestoneNote(capD)));
ok('the projection did not mark the pickup leg delivered by the pickup photo', sh.legs.find((l) => l.seq === last.seq)!.milestones[0].pod !== true);
ok('pickup legs are the ones that start with the pickup', pickupLegs(sh).join(',') === String(last.seq) && legsFor(sh, 'pickup').join(',') === String(last.seq) && legsFor(sh, 'delivery').join(',') === String(last.seq));

// 7. a claim's evidence has both photos, and a damage decision works on either
const decided = (captureId: string, damaged: boolean, note?: string): KernelEvent =>
  ({ id: `d-${captureId}`, aggregateId: SID, shipmentId: SID, type: 'DAMAGE_DECIDED', captureId, legSeq: last.seq, damaged, ...(note ? { note } : {}), occurredAt: now, recordedAt: now, source: 'manual', actor: 'u1' }) as KernelEvent;
const judged = project([...events, decided('cap-pick-0001', false), decided('cap-deliv-0001', true, 'Two cartons crushed')], now).get(SID)!;
const ev = photoEvidence(judged, last.seq);
ok('the claim evidence lists the pickup photo with its decision', ev.some((e) => e.stage === 'pickup' && /Driver photo at pickup on leg \d+, handed over by S\. Iyer: no damage seen/.test(e.what)), JSON.stringify(ev));
ok('and the delivery photo with its decision, worded as before', ev.some((e) => e.stage === 'delivery' && /Driver photo, signed by R\. Mehta: damage confirmed: Two cartons crushed/.test(e.what)));
ok('in time order, pickup first', ev[0].stage === 'pickup' && ev[ev.length - 1].stage === 'delivery');
ok('a pickup photo on a later leg is not evidence for an earlier leg', photoEvidence(judged, first.seq).length === 0);
ok('a decision on the pickup photo is kept by capture', projectDamage(judged.events).get('cap-pick-0001')?.damaged === false);

done();
