// Proof of delivery from the driver's phone (server/pod, issue #135) against the local Supabase: a contributor
// makes a link for a live shipment's leg, the phone uploads a photo and signature through signed URLs and sends
// the record; the delivery becomes a live milestone only by the shared matching rule, the evidence is kept as
// POD_CAPTURED (out of the client copy), a retry makes no duplicates, a second capture and an expired link are
// refused, recorded evidence cannot be replaced, and a viewer cannot make links, nor anyone for a practice
// shipment; a link to a leg that does not end in delivery is refused. A pickup link (#827) records the pickup
// actual by the same rule and a POD_CAPTURED with stage 'pickup', never proof of delivery; a pickup link on a leg
// that does not start with the pickup, and a stage that is neither, are refused.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { makePlan, creationEvent } from '../../src/kernel/sim';
import { flatten } from '../../src/kernel/projector';
import { eventDocId } from '../../src/kernel/work';
import type { KernelEvent, ShipmentPlan } from '../../src/kernel/types';
import { handlePod } from '../../server/pod/edge';
import type { Env } from '../../server/ai/handler';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);
const H = 3600_000;
// the smallest valid JPEG and PNG are enough: the bucket checks the type, not the picture
const JPEG = Uint8Array.from(atob('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q=='), (c) => c.charCodeAt(0));
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='), (c) => c.charCodeAt(0));

describe.skipIf(!(URL && ANON && SERVICE))('proof of delivery from the driver', () => {
  let admin: SupabaseClient;
  let contributor: SupabaseClient;
  let viewer: SupabaseClient;
  const env: Env = {};
  const now = Date.now();
  let team = '';
  const users: string[] = [];
  let sid = '';
  let practice = '';
  let sid2 = '';
  let lastLeg = 0;
  const call = (body: unknown, at = now) => handlePod(new Request('http://fn.test/pod', { method: 'POST', body: JSON.stringify(body) }), env, at).then(async (r) => ({ status: r.status, body: await r.json() }));
  const events = async () => {
    const { data } = await admin.from('docs').select('id, data').eq('team_id', team).eq('collection', 'events');
    return flatten(data as { id: string; data: Record<string, unknown> }[]);
  };
  const signIn = async (role: 'contributor' | 'viewer') => {
    const email = `pod-${role}-${tag}@example.test`;
    const password = `pw-${tag}-${Math.random().toString(36).slice(2)}`;
    const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (u.error) throw u.error;
    users.push(u.data.user.id);
    await admin.from('memberships').insert({ team_id: team, user_id: u.data.user.id, role });
    const c = createClient(URL!, ANON!, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password });
    if (s.error) throw s.error;
    return c;
  };
  const mint = async (leg = lastLeg, hours = 72, who = contributor, shipment = sid) => who.rpc('create_pod_link', { team, shipment, leg, hours });
  const deliver = async (t: string, captureId: string, capturedAt = now - 10 * 60_000, extra: Record<string, unknown> = {}) => {
    const up = await call({ t, op: 'upload', captureId });
    if (up.status !== 200) return up;
    for (const [url, bytes, type] of [[up.body.photo, JPEG, 'image/jpeg'], [up.body.signature, PNG, 'image/png']] as const) {
      const r = await fetch(url, { method: 'PUT', headers: { 'content-type': type }, body: bytes });
      expect(r.ok).toBe(true);
    }
    return call({ t, op: 'submit', captureId, name: 'R. Mehta', capturedAt, ...extra });
  };

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    Object.assign(env, { SUPABASE_URL: URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE });
    const t = await admin.from('teams').insert({ name: `POD ${tag}` }).select('id').single();
    if (t.error) throw t.error;
    team = t.data.id;
    // a live shipment whose last leg delivers about now, and a practice one
    for (let i = 0; i < 400 && !sid; i++) {
      const p = makePlan(i, 71, now - 6 * 24 * H);
      const plan: ShipmentPlan = JSON.parse(JSON.stringify(p.plan));
      if (plan.legs.length < 2) continue;
      const leg = plan.legs[plan.legs.length - 1];
      const end = leg.milestones[leg.milestones.length - 1];
      if (Math.abs(end.plannedAt - now) > 3 * 24 * H) continue;
      plan.ref = `4PL-POD-${tag}`;
      sid = `SPOD${tag}`;
      lastLeg = leg.seq;
      const live = { ...creationEvent(sid, plan, now - 6 * 24 * H), ws: 'live' } as KernelEvent;
      sid2 = `SPOD2${tag}`;
      const live2 = { ...creationEvent(sid2, { ...plan, ref: `4PL-POD2-${tag}` }, now - 6 * 24 * H), ws: 'live' } as KernelEvent;
      const sandbox = creationEvent(`SPRAC${tag}`, { ...plan, ref: `4PL-PRAC-${tag}` }, now - 6 * 24 * H);
      practice = sandbox.shipmentId;
      const w = await admin.from('docs').insert({ team_id: team, collection: 'events', id: `batch-${tag}`, data: { kind: 'batch', source: 'manual', label: 'fixture', events: [live, live2, sandbox] } });
      if (w.error) throw w.error;
    }
    expect(sid).not.toBe('');
    contributor = await signIn('contributor');
    viewer = await signIn('viewer');
  }, 60_000);

  afterAll(async () => {
    if (!admin) return;
    for (const dir of [`${team}/${sid}/${lastLeg}`, `${team}/${sid2}/${lastLeg}`]) {
      const { data } = await admin.storage.from('pod').list(dir);
      if (data?.length) await admin.storage.from('pod').remove(data.map((x) => `${dir}/${x.name}`));
    }
    if (team) await admin.from('teams').delete().eq('id', team);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  test('only contributors and admins make links, and only for live shipments', async () => {
    expect((await mint(lastLeg, 72, viewer)).error).not.toBeNull();
    expect((await mint(lastLeg, 72, contributor, practice)).error).not.toBeNull();
    expect((await mint(lastLeg, 500)).error).not.toBeNull();
    const ok = await mint();
    expect(ok.error).toBeNull();
    expect(ok.data).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // only the hash is stored
    const { data: rows } = await admin.from('pod_links').select('token_hash').eq('team_id', team);
    expect(rows!.some((r) => r.token_hash === ok.data)).toBe(false);
  });

  test('a delivery link records proof of delivery as live events, and keeps the evidence out of the client copy', async () => {
    const t = (await mint()).data as string;
    const v = await call({ t, op: 'view' });
    expect(v.body).toMatchObject({ ok: true, state: 'open', delivery: { ref: `4PL-POD-${tag}`, leg: lastLeg } });
    // nothing is recorded before both files arrive
    expect((await call({ t, op: 'submit', captureId: 'cap-early-0001', name: 'R. Mehta', capturedAt: now })).status).toBe(400);
    const earlyUrl = (await call({ t, op: 'upload', captureId: `cap-${tag}-0001` })).body.photo as string;
    const r = await deliver(t, `cap-${tag}-0001`, now - 10 * 60_000, { geo: { lat: 19.07, lon: 72.88, accuracyM: 12 } });
    expect(r.body).toMatchObject({ ok: true, state: 'recorded', milestone: 'recorded' });
    const evs = (await events()).filter((e) => e.shipmentId === sid && e.source === 'driver');
    const ms = evs.find((e) => e.type === 'MILESTONE') as Extract<KernelEvent, { type: 'MILESTONE' }>;
    expect(ms).toMatchObject({ classifier: 'ACT', code: 'DELIVERED', legSeq: lastLeg, pod: true, at: now - 10 * 60_000, ws: 'live' });
    // the actor is the link; the name typed on the phone is the receiver's
    expect(ms.actor).toMatch(/^driver:link-[0-9a-f]{8}$/);
    expect(evs.some((e) => e.type === 'POD_UPLOADED')).toBe(true);
    const cap = evs.find((e) => e.type === 'POD_CAPTURED') as Extract<KernelEvent, { type: 'POD_CAPTURED' }>;
    expect(cap).toMatchObject({ signedBy: 'R. Mehta', receivedAt: now, geo: { lat: 19.07, lon: 72.88, accuracyM: 12 }, milestone: 'recorded' });
    const sha = async (b: Uint8Array) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b as Uint8Array<ArrayBuffer>))].map((x) => x.toString(16).padStart(2, '0')).join('');
    expect(cap.photo.sha256).toBe(await sha(JPEG));
    expect(cap.signature.sha256).toBe(await sha(PNG));
    // the files are there, readable by the team, not by anyone else
    expect((await contributor.storage.from('pod').download(cap.photo.path)).error).toBeNull();
    const anon = createClient(URL!, ANON!, { auth: { persistSession: false } });
    expect((await anon.storage.from('pod').download(cap.photo.path)).data).toBeNull();
    // the client copy (#106) has the milestone and the POD flag, never the photo, name or place
    const { data: copy } = await admin.from('client_events').select('type').eq('team_id', team).eq('shipment_id', sid);
    expect(copy!.map((x) => x.type)).toEqual(expect.arrayContaining(['MILESTONE', 'POD_UPLOADED']));
    expect(copy!.some((x) => x.type === 'POD_CAPTURED')).toBe(false);

    // recorded evidence cannot be replaced: no new upload URLs, and an earlier URL does not overwrite
    const replaced = await fetch(earlyUrl, { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: PNG });
    expect(replaced.ok).toBe(false);
    expect((await contributor.storage.from('pod').download(cap.photo.path)).data!.size).toBe(JPEG.length);
    // the phone sends the same capture again, later: the stored record is returned and nothing changes
    const before = (await events()).length;
    const again = await call({ t, op: 'upload', captureId: `cap-${tag}-0001` }, now + 60_000);
    expect(again.body).toMatchObject({ ok: true, state: 'recorded', milestone: 'recorded' });
    expect(again.body.photo).toBeUndefined();
    expect((await call({ t, op: 'submit', captureId: `cap-${tag}-0001`, name: 'Someone else', capturedAt: now }, now + 60_000)).body).toMatchObject({ state: 'recorded', milestone: 'recorded' });
    expect((await events()).length).toBe(before);
    const { data: row } = await admin.from('docs').select('data').eq('team_id', team).eq('collection', 'events').eq('id', eventDocId(cap)).single(); // a live event's own document (#303)
    expect((row!.data as { event: typeof cap }).event).toMatchObject({ milestone: 'recorded', receivedAt: now, signedBy: 'R. Mehta' });
    // a second, different capture is refused, and the link now shows as done
    expect((await deliver(t, `cap-${tag}-0002`)).status).toBe(409);
    expect((await call({ t, op: 'view' })).body).toMatchObject({ state: 'done' });
  }, 60_000);

  test('an actual already known is not overwritten, and a time in the future goes to the intake queue', async () => {
    const t1 = (await mint()).data as string;
    expect((await deliver(t1, `cap-${tag}-0003`)).body).toMatchObject({ milestone: 'known' });
    // a phone clock a day ahead, on another shipment's delivery with no actual yet: queued, never written
    const t2 = (await mint(lastLeg, 72, contributor, sid2)).data as string;
    const r = await deliver(t2, `cap-${tag}-0004`, now + 24 * H);
    expect(r.body).toMatchObject({ milestone: 'queued' });
    const evs = (await events()).filter((e) => e.shipmentId === sid2 && e.source === 'driver');
    expect(evs.some((e) => e.type === 'MILESTONE')).toBe(false);
    expect(evs.find((e) => e.type === 'POD_CAPTURED')).toMatchObject({ milestone: 'queued' });
    const { data: staged } = await admin.from('docs').select('id, data').eq('team_id', team).eq('collection', 'staging');
    expect(staged!.some((s) => String(s.id).startsWith('stg_pod_') && JSON.stringify(s.data).includes('in the future'))).toBe(true);
  }, 60_000);

  test('a link to a leg that does not end in delivery is refused', async () => {
    const t = (await mint(lastLeg - 1)).data as string;
    expect((await call({ t, op: 'view' })).status).toBe(400);
    expect((await call({ t, op: 'upload', captureId: `cap-${tag}-0006` })).status).toBe(400);
  }, 60_000);

  test('a pickup link records the pickup photo, never proof of delivery (#827)', async () => {
    expect((await contributor.rpc('create_pod_link', { team, shipment: sid, leg: lastLeg, hours: 72, stage: 'loading' })).error).not.toBeNull();
    expect((await viewer.rpc('create_pod_link', { team, shipment: sid, leg: lastLeg, hours: 72, stage: 'pickup' })).error).not.toBeNull();
    const pick = await contributor.rpc('create_pod_link', { team, shipment: sid, leg: lastLeg, hours: 72, stage: 'pickup' });
    expect(pick.error).toBeNull();
    const t = pick.data as string;
    const { data: rows } = await admin.from('pod_links').select('stage').eq('team_id', team);
    expect(rows!.filter((r) => r.stage === 'pickup')).toHaveLength(1);
    expect(rows!.filter((r) => r.stage === 'delivery').length).toBeGreaterThan(0); // links made without a stage
    const v = await call({ t, op: 'view' });
    expect(v.body).toMatchObject({ ok: true, state: 'open', delivery: { ref: `4PL-POD-${tag}`, leg: lastLeg, stage: 'pickup' } });
    const before = (await events()).filter((e) => e.type === 'POD_UPLOADED').length;
    const r = await deliver(t, `cap-${tag}-pick1`, now - 20 * 60_000);
    expect(r.body).toMatchObject({ ok: true, state: 'recorded', milestone: 'recorded' });
    const evs = await events();
    const cap = evs.find((e) => e.type === 'POD_CAPTURED' && e.captureId === `cap-${tag}-pick1`) as Extract<KernelEvent, { type: 'POD_CAPTURED' }>;
    expect(cap).toMatchObject({ stage: 'pickup', signedBy: 'R. Mehta', milestone: 'recorded', ws: 'live' });
    expect(cap.photo.path).toBe(`${team}/${sid}/${lastLeg}/cap-${tag}-pick1-pickup-photo.jpg`);
    expect((await contributor.storage.from('pod').download(cap.photo.path)).error).toBeNull();
    const ms = evs.find((e) => e.type === 'MILESTONE' && e.source === 'driver' && e.code === 'PICKED_UP') as Extract<KernelEvent, { type: 'MILESTONE' }>;
    expect(ms).toMatchObject({ classifier: 'ACT', legSeq: lastLeg, at: now - 20 * 60_000, ws: 'live' });
    expect(ms.pod).toBeUndefined();
    expect(evs.filter((e) => e.type === 'POD_UPLOADED').length).toBe(before);
    // a pickup link on a leg that does not start with the pickup is refused
    const wrong = (await contributor.rpc('create_pod_link', { team, shipment: sid, leg: lastLeg - 1, hours: 72, stage: 'pickup' })).data as string;
    expect((await call({ t: wrong, op: 'view' })).status).toBe(400);
  }, 60_000);

  test('an expired link is refused', async () => {
    const t = (await mint(lastLeg, 1)).data as string;
    expect((await call({ t, op: 'view' })).status).toBe(200);
    expect((await call({ t, op: 'view' }, now + 2 * H)).status).toBe(410);
    expect((await call({ t, op: 'upload', captureId: `cap-${tag}-0005` }, now + 2 * H)).status).toBe(410);
    expect((await call({ t: 'not-a-real-link-but-long-enough-000000', op: 'view' })).status).toBe(404);
    expect((await handlePod(new Request('http://fn.test/pod'), env)).status).toBe(405);
  });
});
