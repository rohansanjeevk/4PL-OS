// Webhooks to clients' own systems (#383): an admin registers a client's URL and what it receives; the worker sends
// signed, client-safe payloads (server/hooks). This module holds what the app and the worker share: the address
// rule (the same as public.valid_webhook_url), the kinds in words, the rows the admin panel reads, and the one event,
// WEBHOOK_PAUSED, written by the worker when a webhook keeps failing so the team's admins are told.
import type { KernelEvent } from './types';
import type { InboxItem } from './inbox';
import type { FamilyId } from './eventfamily';

export type HookKind = 'milestone' | 'eta' | 'exception' | 'pod';
export const HOOK_KINDS: HookKind[] = ['milestone', 'eta', 'exception', 'pod'];
export const HOOK_KIND_WORDS: Record<HookKind, string> = {
  milestone: 'Steps (pickup, departure, arrival, delivery)',
  eta: 'Arrival time changes',
  exception: 'Lateness raised and cleared',
  pod: 'Proof of delivery',
};

export type WebhookEvent = { type: 'WEBHOOK_PAUSED'; webhookId: string; clientId: string; failures: number; reason: string };

/** Security-pack family of each WebhookEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const WEBHOOK_EVENT_FAMILY: Record<WebhookEvent['type'], FamilyId> = {
  WEBHOOK_PAUSED: 'people',
};

/** The same rule as public.valid_webhook_url: https, a host name (no address literal, local or internal name), port 443. */
export function validWebhookUrl(url: string): boolean {
  if (url.length > 500 || !/^https:\/\/[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:443)?(\/[A-Za-z0-9/?&=%._~:@+!$,;*()-]*)?$/.test(url)) return false;
  const host = url.slice(8).split(/[/:?]/)[0];
  return !/(^|\.)(localhost|local|internal|localdomain|home|lan|corp|supabase\.co|supabase\.in)$/.test(host) && !/^[0-9.]+$/.test(host);
}

/** What the add form checks before the database does. */
export function webhookErrors(w: { clientId: string; url: string; kinds: string[] }): string[] {
  const out: string[] = [];
  if (!w.clientId) out.push('Choose a client.');
  if (!validWebhookUrl(w.url.trim())) out.push("Enter an https address on the client's own server, such as https://erp.example.com/hooks/4pl.");
  if (!w.kinds.length) out.push('Choose what the webhook receives.');
  return out;
}

export interface WebhookRow {
  id: string;
  clientId: string;
  url: string;
  kinds: HookKind[];
  createdAt: number;
  failures: number;
  pausedAt?: number;
  pausedReason?: string;
}
export interface HookAttempt {
  webhookId: string;
  deliveryId: string;
  at: number;
  code?: number;
  error?: string;
  ms: number;
}
export const hookState = (w: WebhookRow): 'on' | 'paused' => (w.pausedAt != null ? 'paused' : 'on');

/** The queues the client webhook list filters by (#1970): the same state and failures facts each row states.
 * Failing is a working webhook with failures in a row; a paused webhook is in neither the failing nor the
 * working queue, and needs attention (paused or failing) and working partition the list. */
export type WebhookQueue = 'attention' | 'paused' | 'failing' | 'working' | 'all';
export function filterWebhooks(rows: WebhookRow[], queue: WebhookQueue): WebhookRow[] {
  if (queue === 'all') return rows;
  if (queue === 'paused') return rows.filter((w) => hookState(w) === 'paused');
  if (queue === 'failing') return rows.filter((w) => hookState(w) === 'on' && w.failures > 0);
  if (queue === 'working') return rows.filter((w) => hookState(w) === 'on' && w.failures === 0);
  return rows.filter((w) => hookState(w) === 'paused' || w.failures > 0);
}

/** Pauses in the log as inbox items, for the team's admins: a paused webhook sends nothing until resumed. */
export function fromWebhookPauses(events: KernelEvent[], clientName: (id: string) => string): InboxItem[] {
  const out: InboxItem[] = [];
  for (const e of events) {
    if (e.type !== 'WEBHOOK_PAUSED') continue;
    out.push({ key: `webhook:${e.id}`, kind: 'webhook', subject: `Webhook for ${clientName(e.clientId)} paused after ${e.failures} failed attempts: ${e.reason}`.slice(0, 200), at: e.recordedAt, status: null, ref: e.webhookId });
  }
  return out.sort((a, b) => b.at - a.at);
}
