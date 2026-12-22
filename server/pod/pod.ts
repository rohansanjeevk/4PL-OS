// Proof of delivery from the driver's phone (issue #135). A contributor makes a link for one leg of a live
// shipment (create_pod_link); the driver opens pod.html from it, takes a photo, signs, gives their name, and the
// page sends it here in three steps: view (what is being delivered), upload (signed upload URLs for the photo and
// signature, into the private "pod" bucket), submit (the record).
//
// Nothing is guessed (rule 7). The phone's capture time is the driver's evidence and goes through the same
// matching rule as carrier tracking (server/carriers/match.ts): a delivery actual in the future, at a place that
// is not the leg's, or on a leg whose delivery already has an actual, is never written as a milestone. An
// actual that does not fit goes to the intake queue for a person. The place is the leg's delivery place, which
// the link stands for; the phone's location, when the driver allows it, is kept as evidence only.
//
// A link records one capture. Each capture has its own id, made on the phone, and every event id comes from it,
// so an offline phone sending the same capture again is harmless, while a second, different capture is refused.
// Recorded evidence cannot be replaced: upload URLs never overwrite, none are issued once the link is used, and
// the record carries the SHA-256 of both files. Only a leg that ends in delivery takes a link.
//
// A link may instead be for the pickup (#827, `pod_links.stage`): the leg's first milestone must be the pickup, the
// place is the leg's pickup place, the person who hands the goods over signs, and the pickup actual goes through the
// same matching rule. A pickup capture is not proof of delivery: it writes no POD_UPLOADED and no POD flag, only
// POD_CAPTURED with `stage: 'pickup'`. A link row without a stage (before the migration) is a delivery link.
import { evtId, hash } from '../../src/kernel/ids';
import { LOC } from '../../src/kernel/ref';
import { buildIndex, resolve, type StagingItem } from '../../src/kernel/intake';
import type { KernelEvent, LegState, ShipmentState } from '../../src/kernel/types';
import type { RawDoc } from '../../src/kernel/store';
import { withLiveTeam } from '../read/live';
import { matchMilestone } from '../carriers/match';
import { tokenHash } from '../notify/notify';

export interface PodLink {
  token_hash: string;
  team_id: string;
  shipment_id: string;
  leg_seq: number;
  created_at: string;
  expires_at: string;
  capture_id: string | null;
  used_at: string | null;
  /** absent on a database without the #827 migration: a delivery link */
  stage?: 'pickup' | 'delivery' | null;
}

export interface PodStore {
  link(hash: string): Promise<PodLink | null>;
  /** records the capture on the link if the link is unexpired and unused, or already holds this capture */
  claim(hash: string, captureId: string, now: string): Promise<boolean>;
  /** an upload URL for one new object in the "pod" bucket; it never overwrites */
  signUpload(path: string): Promise<string>;
  /** SHA-256 of an object in the "pod" bucket, hex; null if it is not there */
  sha256(path: string): Promise<string | null>;
  docs(teamId: string, collection: 'events' | 'archive'): Promise<RawDoc[]>;
  insertEvents(teamId: string, events: KernelEvent[]): Promise<void>;
  insertStaging(teamId: string, item: StagingItem & { ws: 'live' }): Promise<void>;
}

/** What the driver is shown: the shipment, leg, place and planned time of the link's stage. */
export interface Delivery {
  ref: string;
  leg: number;
  place: string;
  plannedAt: number | null;
  stage: Stage;
}
export type Stage = 'pickup' | 'delivery';
export const stageOfLink = (l: Pick<PodLink, 'stage'>): Stage => (l.stage === 'pickup' ? 'pickup' : 'delivery');

export interface Capture {
  captureId: string;
  name: string;
  capturedAt: number;
  geo?: { lat: number; lon: number; accuracyM: number };
}

export type PodResult =
  | { ok: true; state: 'open'; delivery: Delivery }
  | { ok: true; state: 'done'; delivery: Delivery }
  | { ok: true; state: 'upload'; photo: string; signature: string }
  | { ok: true; state: 'recorded'; delivery: Delivery; milestone: 'recorded' | 'known' | 'queued' }
  | { ok: false; status: number; reason: string };

const HOUR = 3600_000;
const no = (status: number, reason: string): PodResult => ({ ok: false, status, reason });
export const filesOf = (l: Pick<PodLink, 'team_id' | 'shipment_id' | 'leg_seq' | 'stage'>, captureId: string) => {
  const dir = `${l.team_id}/${l.shipment_id.replace(/[^A-Za-z0-9_-]/g, '_')}/${l.leg_seq}`;
  // the stage is in the file name (#827); delivery files keep the names they always had
  const p = stageOfLink(l) === 'pickup' ? `${captureId}-pickup` : captureId;
  return { photo: `${dir}/${p}-photo.jpg`, signature: `${dir}/${p}-signature.png` };
};
const validCapture = (c: unknown): c is Capture => {
  const x = c as Capture;
  if (!x || typeof x.captureId !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(x.captureId)) return false;
  if (typeof x.name !== 'string' || !x.name.trim() || x.name.length > 80) return false;
  if (typeof x.capturedAt !== 'number' || !Number.isFinite(x.capturedAt)) return false;
  if (x.geo != null) {
    const g = x.geo;
    if (![g.lat, g.lon, g.accuracyM].every((v) => typeof v === 'number' && Number.isFinite(v)) || Math.abs(g.lat) > 90 || Math.abs(g.lon) > 180 || g.accuracyM < 0) return false;
  }
  return true;
};

/** The milestone a link's stage stands for: the leg's first (pickup) or last (delivery). */
const stageMilestone = (leg: LegState, stage: Stage) => (stage === 'pickup' ? leg.milestones[0] : leg.milestones[leg.milestones.length - 1]);

function delivery(s: ShipmentState, leg: LegState, stage: Stage): Delivery {
  const m = stageMilestone(leg, stage);
  const at = stage === 'pickup' ? leg.from : leg.to;
  return { ref: s.plan.ref || s.id, leg: leg.seq, place: LOC[at]?.name ?? at, plannedAt: m?.plannedAt ?? null, stage };
}

/** The link, checked: it exists and has not expired. */
async function openLink(store: PodStore, token: string, now: number): Promise<PodLink | PodResult> {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return no(404, 'This link is not valid.');
  const l = await store.link(await tokenHash(token));
  if (!l) return no(404, 'This link is not valid.');
  if (Date.parse(l.expires_at) <= now) return no(410, `This ${stageOfLink(l)} link has expired. Ask the office for a new one.`);
  return l;
}

/** The shipment and leg behind a link, from the team's live log. */
async function find(store: PodStore, l: PodLink, now: number) {
  const docs = (await Promise.all([store.docs(l.team_id, 'events'), store.docs(l.team_id, 'archive')])).flat();
  return withLiveTeam(docs, now, ({ shipments, events }) => {
    const s = shipments.get(l.shipment_id);
    const leg = s?.legs.find((x) => x.seq === l.leg_seq);
    return s && leg ? { s, leg, events, shipments } : null;
  });
}

/** The record a capture already made, if any: a retry returns it and writes nothing. */
function recorded(events: KernelEvent[], id: string) {
  const e = events.find((x) => x.id === id);
  return e && e.type === 'POD_CAPTURED' ? e.milestone : null;
}

export async function pod(store: PodStore, token: string, op: 'view' | 'upload' | 'submit', body: unknown, now: number): Promise<PodResult> {
  const l = await openLink(store, token, now);
  if ('ok' in l) return l;
  const found = await find(store, l, now);
  if (!found) return no(404, 'This shipment is no longer in the live workspace.');
  const { s, leg } = found;
  const stage = stageOfLink(l);
  const pickup = stage === 'pickup';
  const last = stageMilestone(leg, stage);
  if (pickup && last?.code !== 'PICKED_UP') return no(400, 'This link is not for a pickup. Ask the office for the link to the pickup leg.');
  if (!pickup && last?.code !== 'DELIVERED') return no(400, 'This link is not for a delivery. Ask the office for the link to the delivery leg.');
  const d = delivery(s, leg, stage);
  const sent = pickup ? 'A pickup photo has already been sent from this link.' : 'Proof of delivery has already been sent from this link.';

  if (op === 'view') return l.used_at ? { ok: true, state: 'done', delivery: d } : { ok: true, state: 'open', delivery: d };

  const captureId = (body as { captureId?: unknown })?.captureId;
  if (typeof captureId !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(captureId)) return no(400, 'bad request');
  if (l.used_at && l.capture_id !== captureId) return no(409, sent);
  const id = evtId('driver', s.id, leg.seq, captureId);
  const before = recorded(found.events, id);
  if (before) return { ok: true, state: 'recorded', delivery: d, milestone: before };
  const files = filesOf(l, captureId);

  if (op === 'upload') {
    if (l.used_at) return no(409, sent);
    return { ok: true, state: 'upload', photo: await store.signUpload(files.photo), signature: await store.signUpload(files.signature) };
  }

  if (!validCapture(body)) return no(400, 'bad request');
  const c = body;
  const [photoSha, signatureSha] = await Promise.all([store.sha256(files.photo), store.sha256(files.signature)]);
  if (!photoSha || !signatureSha) return no(400, 'The photo or signature did not arrive. Try sending again.');
  if (!(await store.claim(l.token_hash, captureId, new Date(now).toISOString()))) return no(409, sent);

  // the stage's milestone (pickup or delivery) at its own place, by the shared rule
  const tooEarly = c.capturedAt < Date.parse(l.created_at) - HOUR;
  const m = tooEarly ? ({ kind: 'unmatched', why: "the phone's time is before the link was made" } as const) : matchMilestone(leg, { code: last.code, classifier: 'ACT', at: c.capturedAt, place: last.locationId }, now);
  const milestone = m.kind === 'new' ? 'recorded' : m.kind === 'known' ? 'known' : 'queued';
  const name = c.name.trim();
  // the actor is the link, not a person's name: the name typed on the phone is the receiver's, kept as signedBy
  const base = { aggregateId: s.id, shipmentId: s.id, occurredAt: c.capturedAt, recordedAt: now, source: 'driver', actor: `driver:link-${l.token_hash.slice(0, 8)}`, ws: 'live' };
  const events: KernelEvent[] = [];
  // a pickup is not proof of delivery: no POD flag on the milestone and no POD_UPLOADED
  if (m.kind === 'new') events.push({ ...base, id: evtId('driver', s.id, leg.seq, captureId, 'MS'), type: 'MILESTONE', classifier: 'ACT', code: last.code, legSeq: leg.seq, at: c.capturedAt, locationId: m.locationId, ...(pickup ? {} : { pod: true }) } as KernelEvent);
  if (!pickup) events.push({ ...base, id: evtId('driver', s.id, leg.seq, captureId, 'POD'), type: 'POD_UPLOADED', legSeq: leg.seq } as KernelEvent);
  // a random nonce salts the commitments a purge leaves behind (#392), so a removed name cannot be guessed back
  events.push({ ...base, id, type: 'POD_CAPTURED', nonce: crypto.randomUUID().replace(/-/g, ''), legSeq: leg.seq, captureId, signedBy: name, capturedAt: c.capturedAt, receivedAt: now, photo: { path: files.photo, sha256: photoSha }, signature: { path: files.signature, sha256: signatureSha }, ...(c.geo ? { geo: c.geo } : {}), milestone, ...(pickup ? { stage: 'pickup' } : {}) } as KernelEvent);
  await store.insertEvents(l.team_id, events);

  if (m.kind === 'unmatched') {
    const cand = resolve({ row: 1, refType: 'shipment', ref: s.plan.ref || s.id, code: last.code, classifier: 'ACT', at: c.capturedAt, location: last.locationId, pod: !pickup, include: true, errors: [], warnings: [] }, buildIndex([...found.shipments.values()]), found.shipments);
    cand.warnings.unshift(`Not recorded automatically: ${m.why}.`);
    await store.insertStaging(l.team_id, { id: `stg_pod_${hash(captureId)}`, source: 'driver', label: pickup ? `Pickup photo from ${name}` : `Proof of delivery from ${name}`, createdAt: now, createdBy: 'system', status: 'pending', candidates: [cand], raw: { summary: `The driver's photo and signature are on the shipment; the ${stage} time needs a person.` }, ws: 'live' });
  }
  return { ok: true, state: 'recorded', delivery: d, milestone };
}
