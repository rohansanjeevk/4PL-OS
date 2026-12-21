// Model routing by tier (#413): simple, default and complex jobs map to models from the settings, each falling back
// to AI_MODEL and then the built-in model; costs are counted at the model's own list price (dearest price for an
// unknown model); simple jobs run at low effort; the server-side refusal fallback is sent only to models that have
// it; and the page's 'quick' jobs reach the proxy as 'simple'. A stub Claude API, no key, no network.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ok, done } from './_ok';
import { callClaude, costOf, hasServerFallback, maxCost, MODEL, modelFor, validate } from '../../server/ai/handler';
import { claudeProxy } from '../../src/kernel/providers/claude-proxy';

ok('with no settings every tier uses the built-in model', modelFor({}, 'simple') === MODEL && modelFor({}, 'default') === MODEL && modelFor({}, 'complex') === MODEL);
ok('AI_MODEL moves every tier', modelFor({ AI_MODEL: 'claude-sonnet-5-5' }, 'simple') === 'claude-sonnet-5-5' && modelFor({ AI_MODEL: 'claude-sonnet-5-5' }, 'complex') === 'claude-sonnet-5-5');
const env = { AI_MODEL_SIMPLE: 'claude-haiku-5-5', AI_MODEL_DEEP: 'claude-fable-5-2' };
ok('simple and complex jobs take their own model when set', modelFor(env, 'simple') === 'claude-haiku-5-5' && modelFor(env, 'complex') === 'claude-fable-5-2' && modelFor(env, 'default') === MODEL);

ok('opus is counted at its list price', costOf('claude-opus-5-5', 1000, 100) === 1000 * 4 + 100 * 20);
ok('haiku is counted at its own, lower price', costOf('claude-haiku-5-5', 1000, 100) === Math.ceil(1000 * 0.1 + 100 * 0.5));
ok('haiku over 100,000 prompt tokens is counted at its higher price', costOf('claude-haiku-5-5', 200_000, 0) === 200_000 * 0.5);
ok('an unknown model is counted at the dearest price, never less', costOf('claude-something-new', 1000, 100) === 1000 * 8 + 100 * 40);
const req = { prompt: 'x'.repeat(3000), maxTokens: 1000 };
ok('a simple job reserves far less on the cheaper model', maxCost(req, 'claude-haiku-5-5') * 20 < maxCost(req) && maxCost(req) === (1000 + 200) * 4 + 1000 * 20);
ok('the proxy accepts the simple tier and refuses others', typeof validate({ kind: 'json', prompt: 'x', tier: 'simple' }) === 'object' && typeof validate({ kind: 'json', prompt: 'x', tier: 'turbo' }) === 'string');
ok('server-side fallback only where the model has it', hasServerFallback('claude-opus-5-5') && hasServerFallback('claude-sonnet-5-5') && hasServerFallback('claude-fable-5-2') && !hasServerFallback('claude-haiku-5-5'));

// what reaches the Claude API
const bodies: Record<string, unknown>[] = [];
const stub = createServer((rq, rs) => {
  let raw = '';
  rq.on('data', (c) => (raw += c));
  rq.on('end', () => {
    const body = JSON.parse(raw);
    bodies.push(body);
    rs.setHeader('content-type', 'text/event-stream');
    const send = (event: string, data: unknown) => rs.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    send('message_start', { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 1 } } });
    send('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
    send('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '{"ok":true}' } });
    send('content_block_stop', { type: 'content_block_stop', index: 0 });
    send('message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 100 } });
    send('message_stop', { type: 'message_stop' });
    rs.end();
  });
});
await new Promise<void>((r) => stub.listen(0, '127.0.0.1', r));
const api = { ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: `http://127.0.0.1:${(stub.address() as AddressInfo).port}` };
const cheap = await callClaude(api, { kind: 'json', prompt: 'classify', tier: 'simple', maxTokens: 500 }, 'claude-haiku-5-5');
const b0 = bodies[0] as { model: string; fallbacks?: unknown; output_config: { effort: string } };
ok('a simple job goes to the cheaper model at low effort, with no fallback it does not have', b0.model === 'claude-haiku-5-5' && b0.output_config.effort === 'low' && b0.fallbacks === undefined, JSON.stringify(b0).slice(0, 300));
ok('and is counted at that model\'s price', cheap.cost === costOf('claude-haiku-5-5', 1000, 100));
await callClaude(api, { kind: 'json', prompt: 'plan', tier: 'complex' }, MODEL);
const b1 = bodies[1] as { model: string; fallbacks?: unknown; output_config: { effort: string } };
ok('a complex job keeps the fallback and high effort', b1.model === MODEL && b1.fallbacks === 'default' && b1.output_config.effort === 'high');
stub.close();

// the page's tiers
const sent: string[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (_u: unknown, init?: { method?: string; body?: string }) => {
  if (init?.method === 'POST') sent.push(JSON.parse(init.body!).tier);
  return new Response(JSON.stringify(init?.method === 'POST' ? { json: {} } : { enabled: true }), { status: 200 });
}) as typeof fetch;
try {
  const s = await claudeProxy(async () => 'tok', 'team')();
  await s!.json('a', { modelTier: 'quick' });
  await s!.json('b', { modelTier: 'complex' });
  await s!.json('c', {});
} finally {
  globalThis.fetch = realFetch;
}
ok("the page's quick jobs reach the proxy as simple", sent.join() === 'simple,complex,default', sent.join());
done();
