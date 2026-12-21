// The Claude proxy (server/ai/handler.ts) end to end, except Cloudflare itself: the browser-side provider
// (src/kernel/providers/claude-proxy.ts) -> the handler -> a stub of the Claude API, with sign-in, teams
// and the call log in the local Supabase. Needs the same variables as supabase.test.ts; skipped without.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { handle, maxCost, parseJson, validate, type Env } from '../../server/ai/handler';
import { claudeProxy, type SampleLike } from '../../src/kernel/providers/claude-proxy';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const run = !!(URL && ANON && SERVICE);
const tag = Math.random().toString(36).slice(2, 8);

describe('handler rules that need no servers', () => {
  test('requests are validated', () => {
    expect(validate({ kind: 'text', prompt: 'hi' })).toMatchObject({ kind: 'text', tier: 'default' });
    expect(validate({ kind: 'sql', prompt: 'x' })).toBeTypeOf('string');
    expect(validate({ kind: 'json', prompt: '' })).toBeTypeOf('string');
    expect(validate({ kind: 'json', prompt: 'x'.repeat(400_001) })).toBe('prompt_too_large');
    expect(validate({ kind: 'json', prompt: 'x', maxTokens: 999_999 })).toBeTypeOf('string');
    expect(validate({ kind: 'json', prompt: 'x', images: [{ mediaType: 'application/pdf', data: '' }] })).toBe('image_rejected');
    const big = { mediaType: 'image/png', data: 'A'.repeat(6_000_000) };
    expect(validate({ kind: 'json', prompt: 'x', images: [big, big, big] })).toMatchObject({ kind: 'json' });
    expect(validate({ kind: 'json', prompt: 'x', images: [big, big, big, big] })).toBe('prompt_too_large');
  });
  test('a JSON reply is read even inside a code fence or prose', () => {
    expect(parseJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(parseJson('Here it is: [1,2] done')).toEqual([1, 2]);
    expect(() => parseJson('no json here')).toThrow();
  });
  test('the reservation covers the largest possible reply', () => {
    expect(maxCost({ prompt: 'x'.repeat(3000), maxTokens: 1000 })).toBe((1000 + 200) * 4 + 1000 * 20);
  });
  test('a failure in any step comes back as readable JSON naming the step, never a key', async () => {
    const env = { ANTHROPIC_API_KEY: 'k', SUPABASE_URL: 'http://127.0.0.1:9/ ', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_abc', SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_xyz' };
    const r = await handle(new Request('http://x/api/ai', { method: 'POST', headers: { authorization: 'Bearer t' }, body: JSON.stringify({ kind: 'text', prompt: 'hi' }) }), env);
    const body = await r.json();
    expect(r.status).toBe(502);
    expect(body.code).toBe('proxy_error');
    expect(body.message).toContain('checking sign-in');
    expect(JSON.stringify(body)).not.toMatch(/sb_secret|sb_publishable/);
  });
  test('switched off without its settings: GET says so, POST refuses', async () => {
    expect(await (await handle(new Request('http://x/api/ai'), {})).json()).toMatchObject({ enabled: false });
    expect((await handle(new Request('http://x/api/ai', { method: 'POST', body: '{}' }), {})).status).toBe(503);
  });
});

describe.skipIf(!run)('Claude proxy against Supabase and a stub Claude API', () => {
  let admin: SupabaseClient;
  let stub: Server;
  let app: Server;
  let appUrl = '';
  const calls: { body: any; headers: Record<string, unknown> }[] = [];
  const env: Env = {};
  const made: string[] = [];
  const teams: string[] = [];
  const users: Record<string, { sb: SupabaseClient; id: string; token: string }> = {};

  const user = async (name: string) => {
    const email = `ai-${name}-${tag}@example.test`;
    const password = `pw-${tag}-${name}-0123456789`;
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    made.push(data.user!.id);
    const sb = createClient(URL!, ANON!, { auth: { persistSession: false } });
    const s = await sb.auth.signInWithPassword({ email, password });
    if (s.error) throw s.error;
    users[name] = { sb, id: data.user!.id, token: s.data.session!.access_token };
    return users[name];
  };
  const proxy = (name: string, team: string): Promise<SampleLike | null> => claudeProxy(async () => users[name]?.token ?? null, team, `${appUrl}/api/ai`)();

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    // a stub of POST /v1/messages: the prompt decides the answer
    stub = createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const body = JSON.parse(raw);
        calls.push({ body, headers: req.headers });
        const prompt: string = body.messages[0].content.at(-1).text;
        const text = prompt.includes('JSON') ? '```json\n{"ok":true,"n":3}\n```' : prompt.includes('BROKEN') ? 'not json' : 'A short brief.';
        const refuse = prompt.includes('REFUSE');
        res.setHeader('content-type', 'text/event-stream');
        const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        send('message_start', { type: 'message_start', message: { id: 'msg_stub', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 1 } } });
        if (!refuse) {
          send('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
          send('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } });
          send('content_block_stop', { type: 'content_block_stop', index: 0 });
        }
        send('message_delta', { type: 'message_delta', delta: { stop_reason: refuse ? 'refusal' : 'end_turn', stop_sequence: null }, usage: { output_tokens: prompt.includes('EXPENSIVE') ? 30_000 : 200 } });
        send('message_stop', { type: 'message_stop' });
        res.end();
      });
    });
    await new Promise<void>((r) => stub.listen(0, '127.0.0.1', r));
    Object.assign(env, {
      ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: `http://127.0.0.1:${(stub.address() as AddressInfo).port}`,
      SUPABASE_URL: URL, SUPABASE_PUBLISHABLE_KEY: ANON, SUPABASE_SERVICE_ROLE_KEY: SERVICE, AI_DAILY_BUDGET_USD: '1',
    } satisfies Env);
    // the handler behind a plain HTTP server, as Cloudflare would call it
    app = createServer(async (req, res) => {
      let raw = '';
      for await (const c of req) raw += c;
      const r = await handle(new Request(`http://local${req.url}`, { method: req.method, headers: req.headers as Record<string, string>, body: req.method === 'POST' ? raw : undefined }), env);
      res.writeHead(r.status, { 'content-type': 'application/json' });
      res.end(await r.text());
    });
    await new Promise<void>((r) => app.listen(0, '127.0.0.1', r));
    appUrl = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;

    const ana = await user('ana');
    await user('ben');
    await user('out');
    // only an admin of a team, or someone the owner lists in team_founders, starts a team
    await admin.from('team_founders').upsert({ user_id: (await ana.sb.auth.getSession()).data.session!.user.id });
    const t = await ana.sb.rpc('create_team', { team_name: `AI ${tag}` });
    if (t.error) throw t.error;
    teams.push(t.data as string);
    const add = await ana.sb.from('memberships').insert({ team_id: t.data, user_id: users.ben.id, role: 'viewer' });
    if (add.error) throw add.error;
  }, 60_000);

  afterAll(async () => {
    stub?.close();
    app?.close();
    if (!admin) return;
    if (teams.length) await admin.from('teams').delete().in('id', teams);
    for (const id of made) await admin.auth.admin.deleteUser(id);
  });

  test('a member gets JSON back, and the key never left the server', async () => {
    const s = await proxy('ana', teams[0]);
    expect(s).not.toBeNull();
    expect(await s!.json('Return JSON please', { modelTier: 'complex' })).toEqual({ ok: true, n: 3 });
    const last = calls.at(-1)!;
    expect(last.body.stream).toBe(true);
    expect(last.headers.authorization).toBe('Bearer test-key'); // the SDK sends the key this way
    expect(last.body.model).toBe('claude-opus-5-5');
    expect(last.body.output_config).toEqual({ effort: 'high' });
    expect(last.body.fallbacks).toBe('default');
  });

  test('text calls work for a viewer too', async () => {
    const s = await proxy('ben', teams[0]);
    expect((await s!('Write a brief', {})).text).toBe('A short brief.');
  });

  test('a refusal and an unreadable answer come back as their codes', async () => {
    const s = await proxy('ana', teams[0]);
    await expect(s!.json('REFUSE this')).rejects.toMatchObject({ code: 'refused' });
    await expect(s!.json('BROKEN answer')).rejects.toMatchObject({ code: 'invalid_json' });
  });

  test('someone not signed in, or on no team, is turned away before Claude is called', async () => {
    const before = calls.length;
    const anon = claudeProxy(async () => null, teams[0], `${appUrl}/api/ai`);
    await expect((await anon())!.json('JSON')).rejects.toMatchObject({ code: 'session_expired' });
    const forged = claudeProxy(async () => 'not-a-real-token', teams[0], `${appUrl}/api/ai`);
    await expect((await forged())!.json('JSON')).rejects.toMatchObject({ code: 'session_expired' });
    await expect((await proxy('out', teams[0]))!.json('JSON')).rejects.toMatchObject({ code: 'not_granted' });
    expect(calls.length).toBe(before);
  });

  test('every call is logged with its size, tokens and cost, never the prompt', async () => {
    const mine = await users.ana.sb.from('ai_calls').select('*').eq('user_id', users.ana.id).order('at');
    expect(mine.data!.map((r) => r.status)).toEqual(['ok', 'refused', 'ok']);
    expect(mine.data![0]).toMatchObject({ kind: 'json', tier: 'complex', input_tokens: 1000, output_tokens: 200, cost_micro_usd: 1000 * 4 + 200 * 20 });
    expect(Object.keys(mine.data![0])).not.toContain('prompt');
    // a viewer sees only their own calls; the admin sees the team's
    const ben = await users.ben.sb.from('ai_calls').select('user_id');
    expect(new Set(ben.data!.map((r) => r.user_id))).toEqual(new Set([users.ben.id]));
    const all = await users.ana.sb.from('ai_calls').select('user_id').eq('team_id', teams[0]);
    expect(new Set(all.data!.map((r) => r.user_id))).toEqual(new Set([users.ana.id, users.ben.id]));
    // and no one can write to the log from the browser
    const forged = await users.ana.sb.from('ai_calls').insert({ team_id: teams[0], user_id: users.ana.id, kind: 'text', tier: 'default', model: 'x', prompt_chars: 0, status: 'ok' });
    expect(forged.error).not.toBeNull();
    const wipe = await users.ana.sb.from('ai_calls').delete().eq('user_id', users.ana.id).select();
    expect(wipe.data ?? []).toEqual([]);
  });

  test('the monitor reads counts of the last hour, with no team data (?health=1)', async () => {
    const plain = await (await handle(new Request('http://x/api/ai'), env)).json();
    expect(plain).not.toHaveProperty('errorsLastHour');
    const h = await (await handle(new Request('http://x/api/ai?health=1'), env)).json();
    expect(h).toMatchObject({ enabled: true });
    expect(h.callsLastHour).toBeGreaterThanOrEqual(3);
    expect(typeof h.errorsLastHour).toBe('number');
    expect(Object.keys(h).sort()).toEqual(['callsLastHour', 'enabled', 'errorsLastHour', 'images', 'model', 'models']);
  });

  test('the daily budget is enforced before Claude is called', async () => {
    const before = calls.length;
    const s = await proxy('ben', teams[0]);
    // $1 a day: a call that really cost $0.60, then one whose reply could cost up to $0.64, cannot both fit
    await s!('EXPENSIVE brief', { maxTokens: 32_000 });
    await expect(s!('Write a brief', { maxTokens: 32_000 })).rejects.toMatchObject({ code: 'budget_exceeded' });
    // a small call still fits in what is left
    expect((await s!('Write a brief', { maxTokens: 1000 })).text).toBe('A short brief.');
    expect(calls.length).toBe(before + 2);
    // the refused call never reached Claude, so it leaves no row: the monitor counts 'error' rows as failures (#266)
    const log = await users.ben.sb.from('ai_calls').select('status, cost_micro_usd').order('at');
    expect(log.data!.slice(-2).map((r) => r.status)).toEqual(['ok', 'ok']);
  });

  test('with the proxy switched off, the app gets no AI and uses its rule-based answers', async () => {
    const key = env.ANTHROPIC_API_KEY;
    delete env.ANTHROPIC_API_KEY;
    try {
      expect(await proxy('ana', teams[0])).toBeNull();
    } finally {
      env.ANTHROPIC_API_KEY = key;
    }
  });

  test('with routing on, a simple job runs on the cheaper model and is logged with it (#413)', async () => {
    env.AI_MODEL_SIMPLE = 'claude-haiku-5-5';
    try {
      const s = await proxy('ana', teams[0]);
      expect(await s!.json('Return JSON please', { modelTier: 'quick' })).toEqual({ ok: true, n: 3 });
      const last = calls.at(-1)!;
      expect(last.body.model).toBe('claude-haiku-5-5');
      expect(last.body.output_config).toEqual({ effort: 'low' });
      expect(last.body.fallbacks).toBeUndefined();
      const row = await users.ana.sb.from('ai_calls').select('tier, model, status, cost_micro_usd').eq('user_id', users.ana.id).order('at', { ascending: false }).limit(1);
      expect(row.data![0]).toMatchObject({ tier: 'simple', model: 'claude-haiku-5-5', status: 'ok', cost_micro_usd: Math.ceil(1000 * 0.1 + 200 * 0.5) });
    } finally {
      delete env.AI_MODEL_SIMPLE;
    }
  });
});
