// The analytics feed (#37) against the local Supabase: the Edge Function's handler reads with the caller's
// own sign-in, so row-level security and the scope rules together decide what comes out. An admin gets money,
// a viewer does not, a portal user gets their own client's feed from the client-safe copy, practice data never
// appears, and someone off the team gets nothing.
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

describe.skipIf(!(URL && ANON && SERVICE))('the analytics feed, read with each person’s own sign-in', () => {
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
    const id = `F${clientId}${i}${tag}${live ? '' : 'sbx'}`;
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
    const email = `feed-${name}-${tag}@example.test`;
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
    const r = await handleFeed(new Request(`https://x.test/functions/v1/feed?${qs}`, { headers: who ? { authorization: `Bearer ${tokens[who] ?? who}` } : {} }), { SUPABASE_URL: URL, SUPABASE_PUBLISHABLE_KEY: ANON }, now);
    const text = await r.text();
    return { status: r.status, text, body: r.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null };
  };
  const period = () => `team=${team}&from=${new Date(now - 60 * D).toISOString()}&to=${new Date(now + 1000).toISOString()}`;

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    const ana = await person('ana');
    // only an admin of a team, or someone the owner lists in team_founders, starts a team
    await admin.from('team_founders').upsert({ user_id: (await ana.auth.getSession()).data.session!.user.id });
    const t = await ana.rpc('create_team', { team_name: `Feed ${tag}` });
    if (t.error) throw t.error;
    team = t.data as string;
    await person('vik', (id) => admin.from('memberships').insert({ team_id: team, user_id: id, role: 'viewer' }));
    await person('kes', (id) => admin.from('client_members').insert({ team_id: team, user_id: id, client_id: 'KES' }));
    await person('out');
    const events = [...[1, 2, 3, 4].flatMap((i) => book(i, 'KES', true)), ...[5, 6, 7].flatMap((i) => book(i, 'AUR', true)), ...book(8, 'KES', false)];
    const w = await ana.from('docs').insert({ team_id: team, collection: 'events', id: `batch-${tag}`, data: { kind: 'batch', source: 'manual', label: 'fixture', events } });
    if (w.error) throw w.error;
  }, 90_000);

  afterAll(async () => {
    if (!admin) return;
    if (team) await admin.from('teams').delete().eq('id', team);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  test('an admin gets every table, money included, and only live shipments', async () => {
    const r = await get('ana', period());
    expect(r.status).toBe(200);
    expect(r.body.meta.scope).toBe('admin');
    expect(Object.keys(r.body.tables).sort()).toEqual(['costs', 'definitions', 'emissions', 'exceptions', 'legs', 'measures', 'milestones', 'shipments']);
    const ids = new Set(r.body.tables.shipments.rows.map((x: { shipment_id: string }) => x.shipment_id));
    expect(ids.size).toBeGreaterThanOrEqual(6);
    expect([...sandboxIds].some((id) => r.text.includes(id))).toBe(false);
  });

  test('a viewer gets the same without money', async () => {
    const r = await get('vik', period());
    expect(r.status).toBe(200);
    expect(r.body.meta.scope).toBe('team');
    expect(r.body.tables.costs).toBeUndefined();
    expect(r.text).not.toMatch(/"(cost|revenue|margin|recovered)[a-z_]*"\s*:/i);
    expect((await get('vik', `${period()}&table=costs`)).status).toBe(403);
  });

  test("a portal user gets their own client's feed from the client-safe copy", async () => {
    const r = await get('kes', period());
    expect(r.status).toBe(200);
    expect(r.body.meta.scope).toBe('client');
    expect(r.body.meta.clientId).toBe('KES');
    const rows = r.body.tables.shipments.rows as { client_id: string }[];
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((x) => x.client_id === 'KES')).toBe(true);
    expect(r.body.tables.costs).toBeUndefined();
    expect(r.body.tables.exceptions).toBeUndefined();
    expect([...sandboxIds].some((id) => r.text.includes(id))).toBe(false);
    expect((await get('kes', `${period()}&client=AUR`)).status).toBe(403);
  });

  test('a team member can see what the client would get', async () => {
    const r = await get('ana', `${period()}&scope=client&client=KES`);
    const c = await get('kes', period());
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body.tables)).toBe(JSON.stringify(c.body.tables));
  });

  test('a table comes as CSV', async () => {
    const r = await get('ana', `${period()}&table=measures&format=csv`);
    expect(r.status).toBe(200);
    expect(r.text.startsWith('measure_id,measure,period,value,n,low,high,unit,estimate\r\n')).toBe(true);
  });

  test('someone off the team, or not signed in, gets nothing', async () => {
    expect((await get('out', period())).status).toBe(403);
    expect((await get(null, period())).status).toBe(401);
    expect((await get('not-a-token', period())).status).toBe(401);
  });
});
