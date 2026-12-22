// Client webhooks (#383): the address rule, the signature a client checks, what the worker queues (arrival changes
// past the mode's grace, lateness opened and cleared, only the webhook's own client), and how it sends (signed, no
// redirects, backoff, a pause after 10 failures in a row with an event for the admins).
import { createHmac } from 'node:crypto';
import { ok, done } from './_ok';
import { BACKOFF_MIN, CLIENT_EXCEPTION_RULES, MAX_ATTEMPTS, PAUSE_AFTER, queueTeam, sendDue, sign, type Delivery, type HookStore, type Webhook } from '../../server/hooks/hooks';
import { fromWebhookPauses, validWebhookUrl, webhookErrors } from '../../src/kernel/webhooks';
import type { ExceptionState, ShipmentState } from '../../src/kernel/types';

const H = 36e5;
const now = Date.UTC(2026, 11, 19, 10);

// ---------- the address rule ----------
ok('an https address on a host name is allowed', validWebhookUrl('https://erp.example.com/hooks/4pl?x=1'));
for (const bad of ['http://erp.example.com/x', 'https://localhost/x', 'https://10.0.0.1/x', 'https://127.0.0.1/x', 'https://abc.supabase.co/functions/v1/x', 'https://erp.example.com:8443/x', 'https://intranet/x', 'https://db.internal/x', 'https://[::1]/x', `https://e.com/${'a'.repeat(500)}`])
  ok(`refused: ${bad.slice(0, 50)}`, !validWebhookUrl(bad));
ok('the form names what is missing', webhookErrors({ clientId: '', url: 'nope', kinds: [] }).length === 3);

// ---------- the signature ----------
const sig = await sign('whsec_test', 1700000000, '{"a":1}');
ok('the signature is t=…,v1=HMAC-SHA256 of "t.body"', sig === `t=1700000000,v1=${createHmac('sha256', 'whsec_test').update('1700000000.{"a":1}').digest('hex')}`, sig);

// ---------- a store in memory ----------
function memory(due: Delivery[] = [], secret: string | null = 'whsec_x') {
  const m = {
    state: new Map<string, number>(),
    queued: [] as Parameters<HookStore['queue']>[0],
    attempts: [] as Parameters<HookStore['attempt']>[0][],
    deliveries: new Map<string, Parameters<HookStore['updateDelivery']>[1]>(),
    hooks: new Map<string, Parameters<HookStore['updateWebhook']>[1]>(),
  };
  const store: HookStore = {
    webhooks: async () => [],
    state: async (ids) => new Map([...m.state].filter(([k]) => ids.includes(k.split('|')[0]))),
    setState: async (rows) => rows.forEach((r) => m.state.set(`${r.webhook_id}|${r.key}`, r.value)),
    dropState: async (rows) => rows.forEach((r) => m.state.delete(`${r.webhook_id}|${r.key}`)),
    queue: async (rows) => void m.queued.push(...rows),
    due: async (_t, _n, limit) => due.slice(0, limit),
    secret: async () => secret,
    attempt: async (r) => void m.attempts.push(r),
    updateDelivery: async (id, p) => void m.deliveries.set(id, p),
    updateWebhook: async (id, p) => void m.hooks.set(id, p),
  };
  return { m, store };
}
const ship = (id: string, clientId: string, predictedEta: number, mode: 'ocean' | 'road' = 'ocean'): ShipmentState =>
  ({ id, plan: { ref: `REF-${id}`, clientId, refs: { PO: 'PO1', Container: 'C1', Internal: 'secret' }, legs: [] }, modes: [mode], legs: [], predictedEta, plannedEta: now, status: 'In transit' }) as unknown as ShipmentState;
const exc = (shipmentId: string, rule: string, state: ExceptionState['state'] = 'open'): ExceptionState =>
  ({ id: `exc:${shipmentId}:${rule}:1`, shipmentId, rule, title: 'Internal title', detail: 'Internal detail', severity: 'high', legSeq: 1, openedAt: now - H, ackDueAt: 0, resolveDueAt: 0, state, comments: [] }) as ExceptionState;
const kes: Webhook = { id: 'w-kes', clientId: 'KES', url: 'https://kes.example.com/h', kinds: ['eta', 'exception'], failures: 0 };

// ---------- arrival changes ----------
{
  const { m, store } = memory();
  const a = new Map([['S1', ship('S1', 'KES', now + 100 * H)], ['S2', ship('S2', 'TEX', now + 100 * H)]]);
  ok('the first estimate is only remembered', (await queueTeam(store, 'T', [kes], a, [], now)) === 0 && m.state.get('w-kes|eta:S1') === now + 100 * H);
  ok('another client\'s shipment is not remembered', !m.state.has('w-kes|eta:S2'));
  a.set('S1', ship('S1', 'KES', now + 105 * H));
  ok('a move under the ocean grace (12 h) is not sent', (await queueTeam(store, 'T', [kes], a, [], now)) === 0);
  a.set('S1', ship('S1', 'KES', now + 113 * H));
  ok('a move of 13 h is sent', (await queueTeam(store, 'T', [kes], a, [], now)) === 1);
  const p = m.queued[0].payload as { type: string; shipment: { refs: Record<string, string> }; event: { expectedDelivery: number; previous: number } };
  ok('it carries the new and the previous estimate', p.type === 'eta' && p.event.expectedDelivery === now + 113 * H && p.event.previous === now + 100 * H);
  ok('only client references go out', p.shipment.refs.Container === 'C1' && !('Internal' in p.shipment.refs));
  ok('the same move is not sent twice', (await queueTeam(store, 'T', [kes], a, [], now)) === 0);
}

// ---------- exceptions ----------
{
  const { m, store } = memory();
  const a = new Map([['S1', ship('S1', 'KES', now + 100 * H)], ['S2', ship('S2', 'TEX', now + 100 * H)]]);
  const hook: Webhook = { ...kes, kinds: ['exception'] };
  const n = await queueTeam(store, 'T', [hook], a, [exc('S1', 'ETA_DRIFT'), exc('S1', 'FREE_TIME'), exc('S1', 'RADAR'), exc('S2', 'ETA_DRIFT')], now);
  ok('lateness of the client\'s own shipment is sent, nothing else', n === 1 && CLIENT_EXCEPTION_RULES.has('ETA_DRIFT') && !CLIENT_EXCEPTION_RULES.has('FREE_TIME'), String(n));
  const text = JSON.stringify(m.queued);
  ok('facts only: no internal title or detail', !text.includes('Internal title') && !text.includes('Internal detail') && text.includes('"state":"opened"'));
  ok('still open: not sent again', (await queueTeam(store, 'T', [hook], a, [exc('S1', 'ETA_DRIFT', 'acknowledged')], now)) === 0);
  ok('cleared: sent as closed', (await queueTeam(store, 'T', [hook], a, [], now + H)) === 1 && JSON.stringify(m.queued.at(-1)).includes('"state":"closed"'));
  ok('and forgotten', !m.state.has('w-kes|exc:exc:S1:ETA_DRIFT:1'));
}

// ---------- sending ----------
const d = (id: string, attempts = 0): Delivery => ({ id, webhookId: 'w1', kind: 'milestone', payload: { id, type: 'milestone' }, attempts });
const hook1: Webhook = { id: 'w1', clientId: 'KES', url: 'https://kes.example.com/h', kinds: ['milestone'], failures: 0 };
{
  const { m, store } = memory([d('a')]);
  const calls: { url: string; body: string; headers: Record<string, string> }[] = [];
  const r = await sendDue(store, async (url, body, headers) => (calls.push({ url, body, headers }), 204), 'T', [hook1], now);
  const h = calls[0]?.headers ?? {};
  const [t, v1] = (h['x-4pl-signature'] ?? '').split(',').map((x) => x.split('=')[1]);
  ok('a due delivery is sent and marked sent', r.sent === 1 && m.deliveries.get('a')?.status === 'sent');
  ok('signed over the body with the webhook\'s secret', v1 === createHmac('sha256', 'whsec_x').update(`${t}.${calls[0].body}`).digest('hex') && h['x-4pl-delivery'] === 'a' && h['x-4pl-event'] === 'milestone');
  ok('each attempt is logged', m.attempts.length === 1 && m.attempts[0].code === 204);
}
{
  const { m, store } = memory([d('a')]);
  const r = await sendDue(store, async () => 302, 'T', [hook1], now);
  ok('a redirect is a failure, not followed', r.failed === 1 && /Redirect/.test(m.attempts[0].error ?? ''));
  ok('tried again after the first wait', m.deliveries.get('a')?.status === 'waiting' && m.deliveries.get('a')?.next_at === new Date(now + BACKOFF_MIN[0] * 60_000).toISOString());
}
{
  const { m, store } = memory([d('a', MAX_ATTEMPTS - 1)]);
  await sendDue(store, async () => 500, 'T', [hook1], now);
  ok('given up after the last attempt', m.deliveries.get('a')?.status === 'failed' && m.deliveries.get('a')?.attempts === MAX_ATTEMPTS);
}
{
  const { m, store } = memory([d('a'), d('b')]);
  let called = 0;
  const r = await sendDue(store, async () => (called++, 500), 'T', [{ ...hook1, failures: PAUSE_AFTER - 1 }], now);
  ok('paused at 10 failures in a row, and nothing more is tried in this run', called === 1 && !!m.hooks.get('w1')?.paused_at && r.paused.length === 1);
  const e = r.paused[0] as unknown as { type: string; clientId: string; ws: string; webhookId: string; url?: string };
  ok('the pause is an event for the admins, without the address', e.type === 'WEBHOOK_PAUSED' && e.clientId === 'KES' && e.ws === 'live' && e.url == null && !Object.values(e).some((v) => typeof v === 'string' && v.startsWith('https://')));
  ok('it reaches the bell', fromWebhookPauses(r.paused, () => 'Kestrel')[0]?.subject.startsWith('Webhook for Kestrel paused'));
}
{
  const { m, store } = memory([d('a')]);
  let called = 0;
  await sendDue(store, async () => (called++, 200), 'T', [{ ...hook1, url: 'https://10.1.2.3/x' }], now);
  ok('an address that is not allowed is never called', called === 0 && /not allowed/.test(m.attempts[0].error ?? ''));
}
{
  const { m, store } = memory([d('a')], null);
  let called = 0;
  await sendDue(store, async () => (called++, 200), 'T', [hook1], now);
  ok('no secret, no call', called === 0 && m.attempts[0].error === 'No signing secret.');
}
{
  const { store } = memory([d('a'), d('b')]);
  let called = 0;
  await sendDue(store, async () => (called++, 200), 'T', [hook1], now, { deadline: Date.now() - 1 });
  ok('nothing is sent past the deadline', called === 0);
}

done();
