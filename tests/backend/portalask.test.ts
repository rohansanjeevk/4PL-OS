// The client portal assistant (#417) against the local Supabase and a stub Claude API: a client user's question is
// answered from their own copy with their shipments cited, the call is logged against the client, a team member and
// another client's user are refused, the per-client budget stops Claude and the rules answer, and a question passed to
// the account manager lands in the team's log.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { creationEvent, makePlan } from '../../src/kernel/sim';
import type { KernelEvent } from '../../src/kernel/types';
import { handlePortalAsk } from '../../server/ai/portal';
import type { Env } from '../../server/ai/handler';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);

describe.skipIf(!(URL && ANON && SERVICE))('client portal assistant', () => {
  let admin: SupabaseClient;
  let stub: Server;
  let team = '';
  const users: string[] = [];
  const tokens: Record<string, string> = {};
  const env: Env = {};
  const ref = `4PL-2612-${tag.replace(/[^0-9]/g, '').padEnd(4, '7').slice(0, 4)}`;
  const ask = (token: string, body: object, e: Env = env) =>
    handlePortalAsk(new Request('http://x.test/api/portal-ask', { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ teamId: team, clientId: 'KES', op: 'ask', ...body }) }), e).then(async (r) => ({ status: r.status, body: await r.json() }));

  const person = async (name: string, add?: (id: string) => PromiseLike<unknown>) => {
    const email = `pask-${name}-${tag}@example.test`;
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
    stub = createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const body = JSON.parse(raw);
        const prompt: string = body.messages[0].content.at(-1).text;
        const text = JSON.stringify({ answer: prompt.includes(ref) ? `${ref} is on its way; the expected time is a forecast.` : 'Nothing matches.', cites: prompt.includes(ref) ? [ref] : [] });
        res.setHeader('content-type', 'text/event-stream');
        const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        send('message_start', { type: 'message_start', message: { id: 'msg_stub', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 1 } } });
        send('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
        send('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } });
        send('content_block_stop', { type: 'content_block_stop', index: 0 });
        send('message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 100 } });
        send('message_stop', { type: 'message_stop' });
        res.end();
      });
    });
    await new Promise<void>((r) => stub.listen(0, '127.0.0.1', r));
    Object.assign(env, { ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: `http://127.0.0.1:${(stub.address() as AddressInfo).port}`, SUPABASE_URL: URL, SUPABASE_PUBLISHABLE_KEY: ANON, SUPABASE_SERVICE_ROLE_KEY: SERVICE } satisfies Env);
    const ana = await person('ana');
    await admin.from('team_founders').upsert({ user_id: (await ana.auth.getSession()).data.session!.user.id });
    const t = await ana.rpc('create_team', { team_name: `Portal ask ${tag}` });
    if (t.error) throw t.error;
    team = t.data as string;
    await person('kes', (id) => admin.from('client_members').insert({ team_id: team, user_id: id, client_id: 'KES', display_name: 'Kestrel buyer' }));
    await person('aur', (id) => admin.from('client_members').insert({ team_id: team, user_id: id, client_id: 'AUR', display_name: 'Aurora buyer' }));
    const p = makePlan(1, 4172, Date.now(), 40);
    const live = [
      { ...creationEvent(`PASK${tag}`, { ...p.plan, clientId: 'KES', ref }, p.createdAt), ws: 'live' },
      { ...creationEvent(`PASKA${tag}`, { ...p.plan, clientId: 'AUR', ref: `${ref}9` }, p.createdAt), ws: 'live' },
    ] as KernelEvent[];
    const w = await ana.from('docs').insert({ team_id: team, collection: 'events', id: `batch-${tag}`, data: { kind: 'batch', source: 'manual', label: 'fixture', events: live } });
    if (w.error) throw w.error;
  }, 90_000);

  afterAll(async () => {
    stub?.close();
    if (!admin) return;
    if (team) await admin.from('teams').delete().eq('id', team);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  test('a client user gets an answer citing their own shipment, logged against the client', async () => {
    const r = await ask(tokens.kes, { question: 'Where is my shipment?' });
    expect(r.status).toBe(200);
    expect(r.body.answer.by).toBe('claude');
    expect(r.body.answer.refs).toEqual([{ id: `PASK${tag}`, ref }]);
    expect(JSON.stringify(r.body)).not.toContain(`${ref}9`);
    const { data } = await admin.from('ai_calls').select('client_id, status, team_id').eq('team_id', team);
    expect(data).toEqual([{ client_id: 'KES', status: 'ok', team_id: team }]);
  });

  test('a team member and another client are refused, and a price question is not asked', async () => {
    expect((await ask(tokens.ana, { question: 'Where is my shipment?' })).status).toBe(403);
    expect((await ask(tokens.aur, { question: 'Where is my shipment?' })).status).toBe(403);
    const r = await ask(tokens.kes, { question: 'What did that shipment cost?' });
    expect(r.body.answer.refused).toBe(true);
  });

  test('past the per-client budget the rules answer and nothing is spent', async () => {
    const r = await ask(tokens.kes, { question: 'Where is my shipment?' }, { ...env, AI_PORTAL_CLIENT_DAILY_USD: '0' });
    expect(r.body.answer.by).toBe('rules');
    expect(r.body.answer.held).toMatch(/budget/);
    const { data } = await admin.from('ai_calls').select('status').eq('team_id', team);
    expect(data!.length).toBe(1);
  });

  test('a question passed on lands in the team log', async () => {
    expect((await ask(tokens.kes, { op: 'note', question: 'Can the next delivery come on Monday?' })).status).toBe(200);
    const { data } = await admin.from('docs').select('data').eq('team_id', team).eq('collection', 'events').eq('data->event->>type', 'PORTAL_QUESTION');
    expect(data!.length).toBe(1);
    expect((data![0].data as { event: { clientId: string; ws: string } }).event).toMatchObject({ clientId: 'KES', ws: 'live' });
  });
});
