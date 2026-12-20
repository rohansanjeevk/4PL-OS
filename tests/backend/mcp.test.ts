// The MCP connector (#23) against the local Supabase, read with each person's own sign-in: a team member finds the
// team's live shipment, a client user only their own client's, a person on no team is told so, and no token gets the
// sign-in challenge.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { creationEvent, makePlan } from '../../src/kernel/sim';
import type { KernelEvent } from '../../src/kernel/types';
import { handleMcp } from '../../server/mcp/mcp';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);

describe.skipIf(!(URL && ANON && SERVICE))('MCP connector', () => {
  let admin: SupabaseClient;
  let team = '';
  const users: string[] = [];
  const tokens: Record<string, string> = {};
  const env = { SUPABASE_URL: URL, SUPABASE_PUBLISHABLE_KEY: ANON };
  const ref = `4PL-2612-M${tag}`;
  const call = async (token: string | null, name: string, args: Record<string, unknown> = {}) => {
    const r = await handleMcp(new Request('http://ops.test/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }), env);
    return { status: r.status, header: r.headers.get('www-authenticate'), body: await r.json() };
  };
  const text = (r: { body: { result?: { content?: { text: string }[] } } }) => r.body.result?.content?.[0]?.text ?? '';

  const person = async (name: string, add?: (id: string) => PromiseLike<unknown>) => {
    const email = `mcp-${name}-${tag}@example.test`;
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

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    const ana = await person('ana');
    await admin.from('team_founders').upsert({ user_id: (await ana.auth.getSession()).data.session!.user.id });
    const t = await ana.rpc('create_team', { team_name: `MCP ${tag}` });
    if (t.error) throw t.error;
    team = t.data as string;
    await person('kes', (id) => admin.from('client_members').insert({ team_id: team, user_id: id, client_id: 'KES', display_name: 'Kestrel buyer' }));
    await person('nobody');
    await person('con', (id) => admin.from('memberships').insert({ team_id: team, user_id: id, role: 'contributor' }));
    await person('ben', (id) => admin.from('memberships').insert({ team_id: team, user_id: id, role: 'viewer' }));
    const p = makePlan(1, 4173, Date.now(), 40);
    const live = [
      { ...creationEvent(`MCPK${tag}`, { ...p.plan, clientId: 'KES', ref }, p.createdAt), ws: 'live' },
      { ...creationEvent(`MCPA${tag}`, { ...p.plan, clientId: 'AUR', ref: `${ref}A` }, p.createdAt), ws: 'live' },
    ] as KernelEvent[];
    const w = await ana.from('docs').insert({ team_id: team, collection: 'events', id: `batch-${tag}`, data: { kind: 'batch', source: 'manual', label: 'fixture', events: live } });
    if (w.error) throw w.error;
  }, 90_000);

  afterAll(async () => {
    if (!admin) return;
    if (team) await admin.from('teams').delete().eq('id', team);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  test('no token gets the sign-in challenge', async () => {
    const r = await call(null, 'find_shipment', { query: ref });
    expect(r.status).toBe(401);
    expect(r.header).toContain('resource_metadata="http://ops.test/.well-known/oauth-protected-resource"');
  });

  test("a team member finds the team's shipments", async () => {
    const t = text(await call(tokens.ana, 'find_shipment', { query: `M${tag}` }));
    expect(t).toContain(ref);
    expect(t).toContain(`${ref}A`);
    expect(t).toContain('Kestrel');
  });

  test("a client user sees only their own client's shipment", async () => {
    const t = text(await call(tokens.kes, 'find_shipment', { query: `M${tag}` }));
    expect(t).toContain(ref);
    expect(t).not.toContain(`${ref}A`);
    expect(text(await call(tokens.kes, 'list_exceptions'))).toContain('not shared here');
  });

  test('a person on no team is told so', async () => {
    const r = await call(tokens.nobody, 'find_shipment', { query: ref });
    expect(r.body.result.isError).toBe(true);
    expect(text(r)).toContain('not on any team');
  });

  test('a contributor acknowledges an exception, written as them and logged; a viewer is refused (#412)', async () => {
    const list = text(await call(tokens.con, 'list_exceptions'));
    const id = /id (\S+)$/m.exec(list)?.[1];
    expect(id, list).toBeTruthy();
    const v = await call(tokens.ben, 'acknowledge_exception', { exception_id: id });
    expect(v.body.result.isError).toBe(true);
    const r = await call(tokens.con, 'acknowledge_exception', { exception_id: id });
    expect(r.body.result.isError, text(r)).toBe(false);
    const { data } = await admin.from('docs').select('data, written_by').eq('team_id', team).eq('collection', 'events').in('data->event->>type', ['EXC_ACK', 'AGENT_CALL']);
    const types = data!.map((d) => (d.data as { event: { type: string; actor: string } }).event);
    expect(types.find((e) => e.type === 'EXC_ACK')?.actor).toBe(users[users.length - 2]);
    expect(types.find((e) => e.type === 'AGENT_CALL')?.actor).toBe(`agent:${users[users.length - 2]}`);
    expect(new Set(data!.map((d) => d.written_by))).toEqual(new Set([users[users.length - 2]]));
  });
});
