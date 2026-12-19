// Storage for client webhooks (issue #383), through Supabase's REST API with the service-role key, which only the
// server holds. The worker reads each webhook's signing secret here; nothing else does.
import { supa, type Env } from '../ai/handler';
import type { Delivery, HookStore, Webhook } from './hooks';

const ok = async (r: Response, what: string) => {
  if (!r.ok && r.status !== 206) throw new Error(`${what} ${r.status}`);
  return r;
};
const q = encodeURIComponent;
const inList = (ids: string[]) => `(${ids.map((x) => `"${x.replace(/"/g, '')}"`).join(',')})`;

export function restHookStore(env: Env): HookStore {
  return {
    async webhooks(teamId) {
      const r = await ok(await supa(env, `/rest/v1/webhooks?select=id,client_id,url,kinds,failures&team_id=eq.${q(teamId)}&paused_at=is.null`), 'webhooks');
      return ((await r.json()) as { id: string; client_id: string; url: string; kinds: Webhook['kinds']; failures: number }[]).map((w) => ({ id: w.id, clientId: w.client_id, url: w.url, kinds: w.kinds, failures: w.failures }));
    },
    async state(ids) {
      const out = new Map<string, number>();
      if (!ids.length) return out;
      const r = await ok(await supa(env, `/rest/v1/webhook_state?select=webhook_id,key,value&webhook_id=in.${q(inList(ids))}`), 'webhook state');
      for (const s of (await r.json()) as { webhook_id: string; key: string; value: number }[]) out.set(`${s.webhook_id}|${s.key}`, Number(s.value));
      return out;
    },
    async setState(rows) {
      await ok(await supa(env, '/rest/v1/webhook_state?on_conflict=webhook_id,key', { method: 'POST', headers: { prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(rows) }), 'webhook state write');
    },
    async dropState(rows) {
      for (const r of rows) await ok(await supa(env, `/rest/v1/webhook_state?webhook_id=eq.${q(r.webhook_id)}&key=eq.${q(r.key)}`, { method: 'DELETE', headers: { prefer: 'return=minimal' } }), 'webhook state delete');
    },
    async queue(rows) {
      await ok(await supa(env, '/rest/v1/webhook_deliveries?on_conflict=id', { method: 'POST', headers: { prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify(rows) }), 'webhook queue');
    },
    async due(teamId, now, limit) {
      const r = await ok(
        await supa(env, `/rest/v1/webhook_deliveries?select=id,webhook_id,kind,payload,attempts,webhooks!inner(paused_at)&team_id=eq.${q(teamId)}&status=eq.waiting&next_at=lte.${q(new Date(now).toISOString())}&webhooks.paused_at=is.null&order=created_at&limit=${limit}`),
        'webhook due',
      );
      return ((await r.json()) as { id: string; webhook_id: string; kind: Delivery['kind']; payload: Record<string, unknown>; attempts: number }[]).map((d) => ({ id: d.id, webhookId: d.webhook_id, kind: d.kind, payload: d.payload, attempts: d.attempts }));
    },
    async secret(id) {
      const r = await ok(await supa(env, `/rest/v1/webhook_secrets?select=secret&webhook_id=eq.${q(id)}`), 'webhook secret');
      return ((await r.json()) as { secret: string }[])[0]?.secret ?? null;
    },
    async attempt(row) {
      await ok(await supa(env, '/rest/v1/webhook_attempts', { method: 'POST', headers: { prefer: 'return=minimal' }, body: JSON.stringify(row) }), 'webhook attempt');
    },
    async updateDelivery(id, patch) {
      await ok(await supa(env, `/rest/v1/webhook_deliveries?id=eq.${q(id)}`, { method: 'PATCH', headers: { prefer: 'return=minimal' }, body: JSON.stringify(patch) }), 'webhook delivery update');
    },
    async updateWebhook(id, patch) {
      await ok(await supa(env, `/rest/v1/webhooks?id=eq.${q(id)}`, { method: 'PATCH', headers: { prefer: 'return=minimal' }, body: JSON.stringify(patch) }), 'webhook update');
    },
  };
}
