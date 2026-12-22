// Delivery links from the screen (#152) against the local Supabase: the Supabase provider's `pod` seam makes a link
// for a live shipment's delivery leg as a contributor, refuses a viewer and a practice shipment, and opens a
// photo kept under the team's folder in the private "pod" bucket while refusing a path outside it.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { makePlan, creationEvent } from '../../src/kernel/sim';
import { supabaseBackend } from '../../src/kernel/providers/supabase';
import { deliveryLegs, podUrl } from '../../src/kernel/podlink';
import type { KernelEvent, ShipmentPlan } from '../../src/kernel/types';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);
const H = 3600_000;
const JPEG = Uint8Array.from(atob('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q=='), (c) => c.charCodeAt(0));

describe.skipIf(!(URL && ANON && SERVICE))('delivery links from the shipment screen', () => {
  let admin: SupabaseClient;
  let contributor: SupabaseClient;
  let viewer: SupabaseClient;
  const now = Date.now();
  let team = '';
  const users: string[] = [];
  let sid = '';
  let practice = '';
  let leg = 0;
  const photo = () => `${team}/${sid}/${leg}/photo-${tag}.jpg`;
  const signIn = async (role: 'contributor' | 'viewer') => {
    const email = `podlink-${role}-${tag}@example.test`;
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
  const backend = (sb: SupabaseClient, role: 'contributor' | 'viewer') => supabaseBackend(sb, { teamId: team, teamName: `PODLINK ${tag}`, role });

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    const t = await admin.from('teams').insert({ name: `PODLINK ${tag}` }).select('id').single();
    if (t.error) throw t.error;
    team = t.data.id;
    for (let i = 0; i < 400 && !sid; i++) {
      const plan: ShipmentPlan = JSON.parse(JSON.stringify(makePlan(i, 73, now - 6 * 24 * H).plan));
      const l = plan.legs[plan.legs.length - 1];
      if (l.milestones[l.milestones.length - 1]?.code !== 'DELIVERED') continue;
      plan.ref = `4PL-PODLINK-${tag}`;
      sid = `SPL${tag}`;
      leg = l.seq;
      const live = { ...creationEvent(sid, plan, now - 6 * 24 * H), ws: 'live' } as KernelEvent;
      const sandbox = creationEvent(`SPLP${tag}`, { ...plan, ref: `4PL-PODLINKP-${tag}` }, now - 6 * 24 * H);
      practice = sandbox.shipmentId;
      const w = await admin.from('docs').insert({ team_id: team, collection: 'events', id: `batch-${tag}`, data: { kind: 'batch', source: 'manual', label: 'fixture', events: [live, sandbox] } });
      if (w.error) throw w.error;
    }
    expect(sid).not.toBe('');
    const up = await admin.storage.from('pod').upload(photo(), JPEG, { contentType: 'image/jpeg' });
    if (up.error) throw up.error;
    contributor = await signIn('contributor');
    viewer = await signIn('viewer');
  }, 60_000);

  afterAll(async () => {
    if (!admin) return;
    if (team && sid) await admin.storage.from('pod').remove([photo()]);
    if (team) await admin.from('teams').delete().eq('id', team);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  test('a contributor gets a link for the delivery leg through the seam', async () => {
    const b = backend(contributor, 'contributor');
    expect(b.pod).toBeDefined();
    const token = await b.pod!.link(sid, leg, 72);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(podUrl('https://ops.example.com', token)).toBe(`https://ops.example.com/pod.html#t=${token}`);
    // the leg the screen offers is the one the link was made for
    expect(deliveryLegs({ legs: [{ seq: leg, milestones: [{ code: 'DELIVERED' }] }] } as never)).toEqual([leg]);
  });

  test('a pickup link through the seam is stored as a pickup link (#827)', async () => {
    const token = await backend(contributor, 'contributor').pod!.link(sid, leg, 72, 'pickup');
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const { data } = await admin.from('pod_links').select('stage, leg_seq').eq('team_id', team).eq('stage', 'pickup');
    expect(data).toEqual([{ stage: 'pickup', leg_seq: leg }]);
  });

  test('a viewer, a practice shipment and a lifetime past 7 days are refused', async () => {
    await expect(backend(viewer, 'viewer').pod!.link(sid, leg, 72)).rejects.toThrow();
    await expect(backend(contributor, 'contributor').pod!.link(practice, leg, 72)).rejects.toThrow();
    await expect(backend(contributor, 'contributor').pod!.link(sid, leg, 169)).rejects.toThrow();
  });

  test('a photo under the team folder opens, a path outside it does not', async () => {
    const b = backend(contributor, 'contributor');
    const url = await b.pod!.fileUrl(photo());
    const r = await fetch(url);
    expect(r.ok).toBe(true);
    expect(new Uint8Array(await r.arrayBuffer()).length).toBe(JPEG.length);
    await expect(b.pod!.fileUrl(`00000000-0000-0000-0000-000000000000/${sid}/${leg}/photo.jpg`)).rejects.toThrow(/not in this team/);
    await expect(b.pod!.fileUrl(`${team}/../other/photo.jpg`)).rejects.toThrow(/not in this team/);
  });
});
