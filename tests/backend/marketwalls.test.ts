// The marketplace's walls (issue #504) against the local Supabase, with 20261220133500_market_walls.sql applied.
// A shipper whose PAN is on a 4PL's live client list is blocked, told only that it is managed, and a block is written
// to both logs; a client a 4PL protected by name is blocked too; anyone else is open. Every table another team can
// read is scanned for team A's private rows (its id and a marker in its client list): none may hold them.
import { readdirSync, readFileSync } from 'node:fs';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);
const marker = `Secret Marker ${tag}`;

describe.skipIf(!(URL && ANON && SERVICE))('marketplace walls', () => {
  let admin: SupabaseClient;
  let ana: SupabaseClient; // 4PL A
  let ben: SupabaseClient; // 4PL B
  let sam: SupabaseClient; // a shipper team
  const teams: Record<string, string> = {};
  const users: string[] = [];
  const now = Date.now();
  const store = async (team: string, id: string, event: Record<string, unknown>) => {
    const full = { id, aggregateId: '_ref:x', shipmentId: '_ref', occurredAt: now, recordedAt: now, source: 'manual', actor: 'admin', ws: 'live', ...event };
    const w = await admin.from('docs').insert({ team_id: team, collection: 'events', id: `live_${id}`, data: { kind: 'event', event: full }, written_by: users[0] });
    if (w.error) throw w.error;
  };
  const person = async (who: string, team: string) => {
    const email = `mw-${who}-${tag}@example.test`;
    const password = `pw-${tag}-${Math.random().toString(36).slice(2)}`;
    const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (u.error) throw u.error;
    users.push(u.data.user.id);
    await admin.from('memberships').insert({ team_id: team, user_id: u.data.user.id, role: 'admin' });
    const c = createClient(URL!, ANON!, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password });
    if (s.error) throw s.error;
    return c;
  };

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    for (const t of ['A', 'B', 'S']) {
      const r = await admin.from('teams').insert({ name: `Walls ${t} ${tag}` }).select('id').single();
      if (r.error) throw r.error;
      teams[t] = r.data.id;
    }
    ana = await person('ana', teams.A);
    ben = await person('ben', teams.B);
    sam = await person('sam', teams.S);
    // 4PL A: a client with a GSTIN, and a removed one; 4PL B: a client protected before its GSTIN is known
    await store(teams.A, `evt_ref_c1_${tag}`, { type: 'REF_CLIENT_SET', client: { id: 'C1', name: marker, short: 'SM', sla: 'standard', gstin: '27AAPFU0939F1ZV' } });
    await store(teams.A, `evt_ref_c2_${tag}`, { type: 'REF_CLIENT_SET', client: { id: 'C2', name: 'Gone Ltd', short: 'G', sla: 'standard', gstin: '29BBBBB1111B1Z5' }, removed: true });
    await store(teams.B, `evt_ref_c9_${tag}`, { type: 'REF_CLIENT_SET', client: { id: 'C9', name: 'Kiran Textiles Pvt Ltd', short: 'KT', sla: 'standard' } });
    await store(teams.B, `evt_prot_c9_${tag}`, { type: 'CLIENT_PROTECTED', clientId: 'C9', protected: true });
    // sandbox events never count
    await admin.from('docs').insert({ team_id: teams.B, collection: 'events', id: `evt_sbx_${tag}`, data: { kind: 'event', event: { id: `evt_sbx_${tag}`, type: 'REF_CLIENT_SET', client: { id: 'S1', name: 'Practice', gstin: '07CCCCC2222C1Z1' }, recordedAt: now } }, written_by: users[0] });
  }, 60_000);

  afterAll(async () => {
    if (!admin) return;
    for (const t of Object.values(teams)) await admin.from('teams').delete().eq('id', t);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  test('a managed shipper is blocked without being told by whom; both logs record it', async () => {
    const r = await sam.rpc('market_gate', { team: teams.S, tax: '27aapfu0939f1zv', company: 'Anything' });
    expect(r.error).toBeNull();
    expect(r.data).toEqual({ open: false, reason: 'managed' });
    expect(JSON.stringify(r.data)).not.toContain(teams.A);
    const mine = (await sam.from('docs').select('data').eq('team_id', teams.S).like('id', 'live_evt_mblock_%')).data ?? [];
    expect(mine.length).toBe(1);
    expect(mine[0].data.event).toMatchObject({ type: 'MARKET_BLOCKED', reason: 'managed', ws: 'live' });
    expect(JSON.stringify(mine)).not.toContain(teams.A);
    expect(JSON.stringify(mine)).not.toContain(marker);
    const theirs = (await ana.from('docs').select('data').eq('team_id', teams.A).like('id', 'live_evt_mblockrec_%')).data ?? [];
    expect(theirs.length).toBe(1);
    expect(theirs[0].data.event).toMatchObject({ type: 'MARKET_BLOCK_RECORDED', clientId: 'C1', match: 'pan' });
    expect(JSON.stringify(theirs)).not.toContain(teams.S);
    // the same PAN on its own, asked again the same day, writes nothing new
    expect((await sam.rpc('market_gate', { team: teams.S, tax: 'AAPFU0939F', company: '' })).data).toEqual({ open: false, reason: 'managed' });
    expect(((await sam.from('docs').select('id').eq('team_id', teams.S).like('id', 'live_evt_mblock_%')).data ?? []).length).toBe(1);
  });

  test('a protected client is matched by name; others are open', async () => {
    expect((await sam.rpc('market_gate', { team: teams.S, tax: '', company: 'KIRAN TEXTILES PRIVATE LIMITED' })).data).toEqual({ open: false, reason: 'managed' });
    expect((await sam.rpc('market_gate', { team: teams.S, tax: '', company: 'Kiran Logistics' })).data).toEqual({ open: true });
    expect((await sam.rpc('market_gate', { team: teams.S, tax: '29BBBBB1111B1Z5', company: '' })).data).toEqual({ open: true }); // removed client
    expect((await sam.rpc('market_gate', { team: teams.S, tax: '07CCCCC2222C1Z1', company: '' })).data).toEqual({ open: true }); // sandbox only
    expect((await sam.rpc('market_gate', { team: teams.S, tax: '', company: '' })).error).not.toBeNull();
    // a team is not matched against its own clients
    expect((await ana.rpc('market_gate', { team: teams.A, tax: '27AAPFU0939F1ZV', company: '' })).data).toEqual({ open: true });
    // only members may ask for their team, and nobody may call the matcher
    expect((await sam.rpc('market_gate', { team: teams.A, tax: 'AAPFU0939F', company: '' })).error).not.toBeNull();
    expect((await sam.rpc('market_managers', { asking: teams.S, q_pan: 'AAPFU0939F', q_key: '' })).error).not.toBeNull();
  });

  test('no table another team can read holds team A private rows', async () => {
    const dir = new globalThis.URL('../../supabase/migrations/', import.meta.url);
    const tables = new Set<string>();
    for (const f of readdirSync(dir)) for (const m of readFileSync(new globalThis.URL(f, dir), 'utf8').matchAll(/create table (?:if not exists )?public\.([a-z_]+)/g)) tables.add(m[1]);
    expect(tables.size).toBeGreaterThan(10);
    for (const t of tables) {
      for (const c of [ben, sam]) {
        const r = await c.from(t).select('*').limit(2000);
        if (r.error) continue; // not readable at all
        const text = JSON.stringify(r.data ?? []);
        expect(text.includes(teams.A), `${t} shows team A's rows to another team`).toBe(false);
        expect(text.includes(marker), `${t} shows team A's client list to another team`).toBe(false);
      }
    }
  });
});
