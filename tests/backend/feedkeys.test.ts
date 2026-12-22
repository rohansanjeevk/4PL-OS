// Feed keys for a scheduled refresh (#173) against the local Supabase: an admin makes a key, the feed reads with
// it and no one signed in, through database functions that check the key each time. A team key gets the team's
// tables with or without money, a client key only its client's client-safe feed; a revoked or expired key gets
// 401; only the hash is stored, and no one but an admin can make, list or revoke keys.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { creationEvent, dueEvents, makePlan } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import type { KernelEvent } from '../../src/kernel/types';
import { handleFeed } from '../../server/feed/edge';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);
const D = 864e5;

describe.skipIf(!(URL && ANON && SERVICE))('feed keys for a scheduled refresh', () => {
  let admin: SupabaseClient;
  let team = '';
  const users: string[] = [];
  const tokens: Record<string, string> = {};
  const now = Date.now();
  const sandboxIds = new Set<string>();

  // a few delivered shipments for two clients, live, and one in the sandbox
  const book = (i: number, clientId: string, live: boolean) => {
    const p = makePlan(i, 5150, now, 40);
    const plan = { ...p.plan, clientId };
    const id = `K${clientId}${i}${tag}${live ? '' : 'sbx'}`;
    const out: KernelEvent[] = [creationEvent(id, plan, p.createdAt)];
    let st = project(out, now).get(id)!;
    const posted = new Set<string>();
    for (let pass = 0; pass < 3; pass++) {
      const due = dueEvents(st, posted, now);
      if (!due.length) break;
      for (const e of due) posted.add(e.id);
      out.push(...due);
      st = project(out, now).get(id)!;
    }
    if (!live) sandboxIds.add(id);
    return out.map((e) => ({ ...e, id: `${e.id}-${tag}`, ...(live ? { ws: 'live' } : {}) }) as KernelEvent);
  };

  const person = async (name: string, add?: (id: string) => PromiseLike<unknown>) => {
    const email = `feedkey-${name}-${tag}@example.test`;
    const password = `pw-${tag}-${name}-0123456789`;
    const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (u.error) throw u.error;
    users.push(u.data.user.id);
    if (add) await add(u.data.user.id);
    const c = createClient(URL!, ANON!, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password });
    if (s.error) throw s.error;
    tokens[name] = s.data.session!.access_token;
    return c;
  };

  const get = async (who: string | null, qs: string) => {
    const r = await handleFeed(new Request(`https://x.test/functions/v1/feed?${qs}`, { headers: who ? { authorization: `Bearer ${who}` } : {} }), { SUPABASE_URL: URL, SUPABASE_PUBLISHABLE_KEY: ANON }, now);
    const text = await r.text();
    return { status: r.status, text, body: r.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null };
  };
  const period = () => `team=${team}&from=${new Date(now - 60 * D).toISOString()}&to=${new Date(now + 1000).toISOString()}`;

  let ana: SupabaseClient;
  let vik: SupabaseClient;

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    ana = await person('ana');
    // only an admin of a team, or someone the owner lists in team_founders, starts a team
    await admin.from('team_founders').upsert({ user_id: (await ana.auth.getSession()).data.session!.user.id });
    const t = await ana.rpc('create_team', { team_name: `Feed keys ${tag}` });
    if (t.error) throw t.error;
    team = t.data as string;
    vik = await person('vik', (id) => admin.from('memberships').insert({ team_id: team, user_id: id, role: 'viewer' }));
    const events = [...[1, 2, 3].flatMap((i) => book(i, 'KES', true)), ...[4, 5].flatMap((i) => book(i, 'AUR', true)), ...book(6, 'KES', false)];
    const w = await ana.from('docs').insert({ team_id: team, collection: 'events', id: `batch-${tag}`, data: { kind: 'batch', source: 'manual', label: 'fixture', events } });
    if (w.error) throw w.error;
  }, 90_000);

  afterAll(async () => {
    if (!admin) return;
    if (team) await admin.from('teams').delete().eq('id', team);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  const make = async (c: SupabaseClient, name: string, scope: string, client: string | null = null, days = 30) =>
    c.rpc('create_feed_key', { team, name, scope, client, days });

  test('only an admin makes, lists or revokes keys, and only the hash is stored', async () => {
    expect((await make(vik, 'viewer try', 'team')).error).not.toBeNull();
    const anon = createClient(URL!, ANON!, { auth: { persistSession: false } });
    expect((await anon.rpc('create_feed_key', { team, name: 'x', scope: 'team', client: null, days: 1 })).error).not.toBeNull();
    expect((await make(ana, 'bad', 'client')).error).not.toBeNull();
    expect((await make(ana, 'bad', 'team', 'KES')).error).not.toBeNull();
    expect((await make(ana, 'bad', 'team', null, 0)).error).not.toBeNull();
    const k = await make(ana, 'Power BI', 'team_money');
    expect(k.error).toBeNull();
    const key = k.data as string;
    expect(key).toMatch(/^fk_[A-Za-z0-9_-]{43}$/);
    const rows = await admin.from('feed_keys').select('*').eq('team_id', team);
    expect(JSON.stringify(rows.data)).not.toContain(key.slice(3));
    expect(rows.data![0].key_hash).toMatch(/^[0-9a-f]{64}$/);
    const list = await ana.rpc('feed_keys_list', { team });
    expect(list.error).toBeNull();
    expect(Object.keys(list.data![0])).not.toContain('key_hash');
    expect((await vik.rpc('feed_keys_list', { team })).error).not.toBeNull();
    expect((await vik.from('feed_keys').select('id')).data).toEqual([]);
    expect((await anon.from('feed_keys').select('id')).data ?? []).toEqual([]);
  });

  test('a team key with money reads the feed as an admin would, with no one signed in, and records the use', async () => {
    const key = (await make(ana, 'money', 'team_money')).data as string;
    const r = await get(key, period());
    expect(r.status).toBe(200);
    expect(r.body.meta.scope).toBe('admin');
    expect(r.body.tables.costs).toBeDefined();
    expect(r.body.tables.shipments.rows.length).toBeGreaterThanOrEqual(5);
    expect([...sandboxIds].some((id) => r.text.includes(id))).toBe(false);
    const used = await ana.rpc('feed_keys_list', { team });
    expect(used.data!.find((x: { name: string }) => x.name === 'money').last_used_at).not.toBeNull();
  });

  test('a team key reads live documents only: a sandbox batch is never sent (egress, #650)', async () => {
    const key = (await make(ana, 'live only', 'team')).data as string;
    const sbx = { ...book(7, 'KES', false)[0], id: `sbx-only-${tag}` };
    const w = await admin.from('docs').insert({ team_id: team, collection: 'events', id: `bat_sbx_${tag}`, data: { kind: 'batch', source: 'sim', label: 'sandbox', events: [sbx] } });
    expect(w.error).toBeNull();
    const anon = createClient(URL!, ANON!, { auth: { persistSession: false } });
    const r = await anon.rpc('feed_key_docs', { key, collection: 'events', page_from: 0, page_size: 1000 });
    expect(r.error).toBeNull();
    const ids = (r.data as { id: string }[]).map((d) => d.id);
    expect(ids).toContain(`batch-${tag}`);
    expect(ids).not.toContain(`bat_sbx_${tag}`);
  });

  test('a team key without money gets no costs', async () => {
    const key = (await make(ana, 'nomoney', 'team')).data as string;
    const r = await get(key, period());
    expect(r.status).toBe(200);
    expect(r.body.meta.scope).toBe('team');
    expect(r.body.tables.costs).toBeUndefined();
    expect(r.text).not.toMatch(/"(cost|revenue|margin|recovered)[a-z_]*"\s*:/i);
    expect((await get(key, `${period()}&table=costs`)).status).toBe(403);
  });

  test('a client key sees only its client, never money or exceptions, and cannot read team documents', async () => {
    const key = (await make(ana, 'KES BI', 'client', 'KES')).data as string;
    const r = await get(key, period());
    expect(r.status).toBe(200);
    expect(r.body.meta.scope).toBe('client');
    const rows = r.body.tables.shipments.rows as { client_id: string }[];
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((x) => x.client_id === 'KES')).toBe(true);
    expect(r.body.tables.costs).toBeUndefined();
    expect(r.body.tables.exceptions).toBeUndefined();
    expect((await get(key, `${period()}&client=AUR`)).status).toBe(403);
    expect((await get(key, `${period()}&scope=client&client=AUR`)).status).toBe(403);
    // straight at the database with the public key: the functions refuse what the scope does not allow
    const anon = createClient(URL!, ANON!, { auth: { persistSession: false } });
    expect((await anon.rpc('feed_key_docs', { key, collection: 'events', page_from: 0, page_size: 10 })).error).not.toBeNull();
    expect((await anon.rpc('feed_key_client_events', { key, client: 'AUR', page_from: 0, page_size: 10 })).error).not.toBeNull();
    const own = await anon.rpc('feed_key_client_events', { key, client: 'KES', page_from: 0, page_size: 1000 });
    expect(own.error).toBeNull();
    expect(JSON.stringify(own.data)).not.toMatch(/cost|revenue|margin/i);
  });

  test('a revoked or expired key gets 401, and so does one for another team', async () => {
    const a = (await make(ana, 'to revoke', 'team')).data as string;
    expect((await get(a, period())).status).toBe(200);
    const id = (await ana.rpc('feed_keys_list', { team })).data!.find((x: { name: string }) => x.name === 'to revoke').id;
    expect((await vik.rpc('revoke_feed_key', { key_id: id })).error).not.toBeNull();
    expect((await ana.rpc('revoke_feed_key', { key_id: id })).error).toBeNull();
    expect((await get(a, period())).status).toBe(401);
    const b = (await make(ana, 'to expire', 'team')).data as string;
    await admin.from('feed_keys').update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq('team_id', team).eq('name', 'to expire');
    expect((await get(b, period())).status).toBe(401);
    expect((await get(`fk_${'x'.repeat(43)}`, period())).status).toBe(401);
    const c = (await make(ana, 'other team', 'team')).data as string;
    expect((await get(c, period().replace(team, '99999999-2222-3333-4444-555555555555'))).status).toBe(403);
  });
});
