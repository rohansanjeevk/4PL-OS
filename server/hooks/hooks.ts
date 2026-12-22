// Webhooks to clients' own systems (issue #383). The database queues steps and proof-of-delivery uploads as they enter
// the client-safe copy (supabase/migrations/…_webhooks.sql); each worker run here
//   1. queues arrival changes and exceptions for the same clients' live shipments, as facts only, and
//   2. sends what is due: signed, never following a redirect, retried with backoff, every attempt logged; a webhook
//      that keeps failing is paused and the team's admins see a WEBHOOK_PAUSED event.
// The worker reads the signing secrets with the service-role key; they never enter the event log or a page.
import type { ExceptionState, KernelEvent, ShipmentState } from '../../src/kernel/types';
import { primaryMode } from '../../src/kernel/analytics';
import { MODE_SLA } from '../../src/kernel/sla';
import { evtId } from '../../src/kernel/ids';
import { validWebhookUrl, type HookKind } from '../../src/kernel/webhooks';

export { validWebhookUrl };

export type { HookKind };
export interface Webhook {
  id: string;
  clientId: string;
  url: string;
  kinds: HookKind[];
  failures: number;
}
export interface Delivery {
  id: string;
  webhookId: string;
  kind: HookKind;
  payload: Record<string, unknown>;
  attempts: number;
}
export interface HookStore {
  /** the team's webhooks that are not paused */
  webhooks(teamId: string): Promise<Webhook[]>;
  /** what each webhook was last sent: `eta:<shipment>` and `exc:<exception id>` */
  state(webhookIds: string[]): Promise<Map<string, number>>;
  setState(rows: { webhook_id: string; key: string; value: number }[]): Promise<void>;
  dropState(rows: { webhook_id: string; key: string }[]): Promise<void>;
  /** insert, ignoring an id already there */
  queue(rows: { id: string; webhook_id: string; team_id: string; kind: HookKind; payload: unknown }[]): Promise<void>;
  /** waiting deliveries of the team's unpaused webhooks whose time has come, oldest first */
  due(teamId: string, now: number, limit: number): Promise<Delivery[]>;
  secret(webhookId: string): Promise<string | null>;
  attempt(row: { delivery_id: string; webhook_id: string; team_id: string; code: number | null; error: string | null; ms: number }): Promise<void>;
  updateDelivery(id: string, patch: { status?: 'waiting' | 'sent' | 'failed'; attempts?: number; next_at?: string; sent_at?: string; last_code?: number | null; last_error?: string | null }): Promise<void>;
  updateWebhook(id: string, patch: { failures?: number; paused_at?: string; paused_reason?: string }): Promise<void>;
}
/** POST a body with these headers; resolves with the HTTP status. Must not follow redirects. */
export type HookPoster = (url: string, body: string, headers: Record<string, string>) => Promise<number>;

/** An address that is not on the public internet: loopback, private, link-local (cloud metadata), carrier-grade NAT,
 *  multicast and reserved ranges, IPv4 and IPv6 (#487). */
export function privateAddress(ip: string): boolean {
  const v = ip.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
  if (mapped) return privateAddress(mapped[1]);
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(v);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  if (!v.includes(':')) return true; // not an address we can read: refuse
  return v === '::' || v === '::1' || /^f[cd]/.test(v) || /^fe[89ab]/.test(v) || /^ff/.test(v) || v.startsWith('64:ff9b:') || v.startsWith('2001:db8:');
}

type Resolver = (host: string, type: 'A' | 'AAAA') => Promise<string[]>;
const denoResolve = (globalThis as { Deno?: { resolveDns?: Resolver } }).Deno?.resolveDns;

/** Whether the webhook's host resolves only to public addresses. The database already refuses address literals and
 *  inside names; this catches a public name that points inside. Where the runtime cannot resolve names, it allows. */
export async function publicHost(url: string, resolve: Resolver | undefined = denoResolve): Promise<boolean> {
  if (!resolve) return true;
  const host = new URL(url).hostname;
  const found: string[] = [];
  for (const t of ['A', 'AAAA'] as const) found.push(...(await resolve(host, t).catch(() => [] as string[])));
  return found.length > 0 && !found.some(privateAddress);
}

export const fetchHookPoster: HookPoster = async (url, body, headers) => {
  if (!(await publicHost(url))) throw new Error('The address points to a private or internal network; nothing was sent.');
  const r = await fetch(url, { method: 'POST', headers, body, redirect: 'manual', signal: AbortSignal.timeout(8_000) });
  await r.body?.cancel();
  return r.status;
};

/** Exceptions a client may hear about, by rule: lateness only. Never radar guesses, cost (free time), documents,
 *  compliance or carrier silence, which are the team's own business. */
export const CLIENT_EXCEPTION_RULES = new Set(['ETA_DRIFT', 'MILESTONE_OVERDUE', 'CUSTOMS_DWELL']);
const CLIENT_REFS = ['PO', 'MBL', 'HBL', 'MAWB', 'HAWB', 'Container', 'LR'];
/** Wait before the next try, by attempts made; the worker runs every 15 minutes, so the shortest waits mean "next run". */
export const BACKOFF_MIN = [1, 5, 30, 120, 720];
export const MAX_ATTEMPTS = 6;
/** a webhook is paused after this many failed attempts in a row */
export const PAUSE_AFTER = 10;
const H = 36e5;

/** An arrival estimate is sent again once it moves by at least the mode's milestone grace (ocean 12 h, air 3 h, road 2 h). */
export const etaStepH = (s: ShipmentState) => MODE_SLA[primaryMode(s)].milestoneGraceH;

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
async function md5ish(s: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))).slice(0, 32);
}
/** The signature header: `t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>" with the secret>`. */
export async function sign(secret: string, t: number, body: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return `t=${t},v1=${hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${body}`)))}`;
}

function shipmentPart(s: ShipmentState) {
  const refs: Record<string, string> = {};
  for (const k of CLIENT_REFS) if (s.plan.refs[k]) refs[k] = s.plan.refs[k];
  return { id: s.id, ref: s.plan.ref, refs };
}

/** 1. Arrival changes and exceptions of the team's webhooks' clients, queued. Returns how many were queued. */
export async function queueTeam(store: HookStore, teamId: string, hooks: Webhook[], shipments: Map<string, ShipmentState>, exceptions: ExceptionState[], now: number): Promise<number> {
  const wanted = hooks.filter((w) => w.kinds.includes('eta') || w.kinds.includes('exception'));
  if (!wanted.length) return 0;
  const state = await store.state(wanted.map((w) => w.id));
  const queue: Parameters<HookStore['queue']>[0] = [];
  const set: Parameters<HookStore['setState']>[0] = [];
  const drop: Parameters<HookStore['dropState']>[0] = [];
  const live = [...shipments.values()].filter((s) => !s.plan.sim);
  for (const w of wanted) {
    const mine = live.filter((s) => s.plan.clientId === w.clientId);
    if (w.kinds.includes('eta')) {
      for (const s of mine) {
        if (s.actualDelivery != null || !Number.isFinite(s.predictedEta)) continue;
        const value = Math.round(s.predictedEta / 60_000) * 60_000;
        const key = `eta:${s.id}`;
        const prev = state.get(`${w.id}|${key}`);
        // the first estimate seen is only remembered: a change is what is sent
        if (prev == null) set.push({ webhook_id: w.id, key, value });
        else if (Math.abs(value - prev) >= etaStepH(s) * H) {
          const id = `whd_${await md5ish(`${w.id}:eta:${s.id}:${value}`)}`;
          queue.push({ id, webhook_id: w.id, team_id: teamId, kind: 'eta', payload: { id, type: 'eta', at: now, shipment: shipmentPart(s), event: { expectedDelivery: value, previous: prev, plannedDelivery: s.plannedEta } } });
          set.push({ webhook_id: w.id, key, value });
        }
      }
    }
    if (w.kinds.includes('exception')) {
      const ids = new Set(mine.map((s) => s.id));
      const open = exceptions.filter((x) => ids.has(x.shipmentId) && CLIENT_EXCEPTION_RULES.has(x.rule) && (x.state === 'open' || x.state === 'acknowledged'));
      const openIds = new Set(open.map((x) => x.id));
      for (const x of open) {
        const key = `exc:${x.id}`;
        if (state.has(`${w.id}|${key}`)) continue;
        const s = shipments.get(x.shipmentId)!;
        const id = `whd_${await md5ish(`${w.id}:exc:${x.id}:${x.openedAt}:opened`)}`;
        queue.push({ id, webhook_id: w.id, team_id: teamId, kind: 'exception', payload: { id, type: 'exception', at: now, shipment: shipmentPart(s), event: { state: 'opened', kind: x.rule, legSeq: x.legSeq, openedAt: x.openedAt } } });
        set.push({ webhook_id: w.id, key, value: x.openedAt });
      }
      for (const [k, openedAt] of state) {
        const [hook, key] = [k.slice(0, k.indexOf('|')), k.slice(k.indexOf('|') + 1)];
        if (hook !== w.id || !key.startsWith('exc:') || openIds.has(key.slice(4))) continue;
        const excId = key.slice(4);
        const sid = excId.split(':')[1];
        const s = shipments.get(sid);
        const id = `whd_${await md5ish(`${w.id}:exc:${excId}:${openedAt}:closed`)}`;
        queue.push({ id, webhook_id: w.id, team_id: teamId, kind: 'exception', payload: { id, type: 'exception', at: now, shipment: s ? shipmentPart(s) : { id: sid }, event: { state: 'closed', kind: excId.split(':')[2], legSeq: Number(excId.split(':')[3]), openedAt, closedAt: now } } });
        drop.push({ webhook_id: w.id, key });
      }
    }
  }
  if (queue.length) await store.queue(queue);
  if (set.length) await store.setState(set);
  if (drop.length) await store.dropState(drop);
  return queue.length;
}

export interface SendResult {
  sent: number;
  failed: number;
  paused: KernelEvent[];
}

/** 2. Send what is due for one team, within the time left. */
export async function sendDue(store: HookStore, post: HookPoster, teamId: string, hooks: Webhook[], now: number, opts: { limit?: number; deadline?: number } = {}): Promise<SendResult> {
  const out: SendResult = { sent: 0, failed: 0, paused: [] };
  if (!hooks.length) return out;
  const byId = new Map(hooks.map((w) => [w.id, { ...w }]));
  const secrets = new Map<string, string | null>();
  // what was queued during this run is due too: its time was stamped by the database after the run began
  for (const d of await store.due(teamId, Math.max(now, Date.now()), opts.limit ?? 20)) {
    if (opts.deadline != null && Date.now() > opts.deadline) break;
    const w = byId.get(d.webhookId);
    if (!w || w.failures >= PAUSE_AFTER) continue; // paused during this run
    if (!secrets.has(w.id)) secrets.set(w.id, await store.secret(w.id));
    const secret = secrets.get(w.id);
    const body = JSON.stringify(d.payload);
    const t = Math.floor(Date.now() / 1000);
    const t0 = Date.now();
    let code: number | null = null;
    let error: string | null = null;
    if (!secret) error = 'No signing secret.';
    else if (!validWebhookUrl(w.url)) error = 'The address is not allowed.';
    else {
      try {
        code = await post(w.url, body, { 'content-type': 'application/json', 'user-agent': '4PL-OS-Webhooks/1', 'x-4pl-delivery': d.id, 'x-4pl-event': d.kind, 'x-4pl-signature': await sign(secret, t, body) });
      } catch (e) {
        error = String((e as Error)?.message ?? e).slice(0, 200);
      }
    }
    const ok = code != null && code >= 200 && code < 300;
    if (!ok && !error) error = code != null && code >= 300 && code < 400 ? `Redirected (${code}); redirects are not followed.` : `The server answered ${code}.`;
    await store.attempt({ delivery_id: d.id, webhook_id: w.id, team_id: teamId, code, error, ms: Date.now() - t0 });
    const attempts = d.attempts + 1;
    if (ok) {
      out.sent++;
      await store.updateDelivery(d.id, { status: 'sent', attempts, sent_at: new Date().toISOString(), last_code: code, last_error: null });
      if (w.failures) await store.updateWebhook(w.id, { failures: 0 });
      w.failures = 0;
      continue;
    }
    out.failed++;
    const gaveUp = attempts >= MAX_ATTEMPTS;
    await store.updateDelivery(d.id, { status: gaveUp ? 'failed' : 'waiting', attempts, next_at: new Date(now + (BACKOFF_MIN[attempts - 1] ?? BACKOFF_MIN.at(-1)!) * 60_000).toISOString(), last_code: code, last_error: error });
    w.failures++;
    if (w.failures >= PAUSE_AFTER) {
      const reason = `Paused after ${w.failures} failed attempts in a row. Last: ${error}`.slice(0, 300);
      await store.updateWebhook(w.id, { failures: w.failures, paused_at: new Date(now).toISOString(), paused_reason: reason });
      out.paused.push({ id: evtId('hook', w.id, now), aggregateId: `hook:${w.id}`, shipmentId: '_team', type: 'WEBHOOK_PAUSED', webhookId: w.id, clientId: w.clientId, failures: w.failures, reason: error ?? '', occurredAt: now, recordedAt: now, source: 'system', actor: 'system', ws: 'live' } as KernelEvent);
    } else await store.updateWebhook(w.id, { failures: w.failures });
  }
  return out;
}
