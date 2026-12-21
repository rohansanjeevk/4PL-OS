// HTTP and storage for alerts (issue #104), through Supabase's REST API with the service-role key, which
// only the server holds.
//
//   POST /functions/v1/act   {t, op: 'view' | 'approve' | 'reject'} from the page act.html on the app.
//                            The token is the only credential: one person, one plan, one use, 72 hours.
//
// The worker uses `restNotifyStore` to find who to tell and to keep the notification log.
import type { Channel, ChannelStore } from './channels';
import { supa, type Env } from '../ai/handler';
import type { KernelEvent } from '../../src/kernel/types';
import { eventDocId } from '../../src/kernel/work';
import type { RawDoc } from '../../src/kernel/store';
import { act, type ActStore, type LinkRow } from './act';
import { simulatedSender, type Member, type NotificationRow, type NotifyStore, type Sender } from './notify';

const ok = async (r: Response, what: string) => {
  if (!r.ok && r.status !== 206) throw new Error(`${what} ${r.status}`);
  return r;
};
const q = encodeURIComponent;

async function docs(env: Env, teamId: string, collection: string): Promise<RawDoc[]> {
  const out: RawDoc[] = [];
  const page = 1000;
  for (let from = 0; ; from += page) {
    const r = await ok(await supa(env, `/rest/v1/docs?select=id,data&collection=eq.${collection}&team_id=eq.${q(teamId)}&order=id`, { headers: { range: `${from}-${from + page - 1}`, 'range-unit': 'items' } }), collection);
    const rows = (await r.json()) as RawDoc[];
    out.push(...rows);
    if (rows.length < page) return out;
  }
}

export function restActStore(env: Env): ActStore {
  return {
    async link(hash) {
      const r = await ok(await supa(env, `/rest/v1/action_links?select=*&token_hash=eq.${q(hash)}`), 'link');
      return ((await r.json()) as LinkRow[])[0] ?? null;
    },
    async claim(hash, decision, now) {
      const res = await supa(env, `/rest/v1/action_links?token_hash=eq.${q(hash)}&used_at=is.null&expires_at=gt.${q(now)}`, { method: 'PATCH', headers: { prefer: 'return=representation' }, body: JSON.stringify({ used_at: now, decision }) });
      if (res.status === 409) return 'taken'; // another person's link for this plan was just used
      const r = await ok(res, 'claim');
      return ((await r.json()) as unknown[]).length === 1;
    },
    async unclaim(hash) {
      await ok(await supa(env, `/rest/v1/action_links?token_hash=eq.${q(hash)}`, { method: 'PATCH', headers: { prefer: 'return=minimal' }, body: JSON.stringify({ used_at: null, decision: null }) }), 'unclaim');
    },
    async role(teamId, userId) {
      const r = await ok(await supa(env, `/rest/v1/memberships?select=role&team_id=eq.${q(teamId)}&user_id=eq.${q(userId)}`), 'role');
      return ((await r.json()) as { role: 'viewer' | 'contributor' | 'admin' }[])[0]?.role ?? null;
    },
    docs: (teamId, collection) => docs(env, teamId, collection),
    async insertEvents(teamId, events: KernelEvent[]) {
      // the same document id the browser uses for a live event (#303), so one written by both is stored once
      const rows = events.map((e) => ({ team_id: teamId, collection: 'events', id: eventDocId(e), data: { kind: 'event', event: e } }));
      await ok(await supa(env, '/rest/v1/docs?on_conflict=team_id,collection,id', { method: 'POST', headers: { prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify(rows) }), 'docs insert');
    },
  };
}

/** The team's Slack and Teams channels, and the log of posts to them. */
export function restChannelStore(env: Env): ChannelStore {
  return {
    async channels(teamId) {
      const r = await ok(await supa(env, `/rest/v1/team_channels?select=kind,url&team_id=eq.${q(teamId)}`), 'channels');
      return (await r.json()) as Channel[];
    },
    async insertPost(row) {
      const r = await ok(
        await supa(env, '/rest/v1/notifications?on_conflict=team_id,user_id,channel,kind,ref&select=id', { method: 'POST', headers: { prefer: 'resolution=ignore-duplicates,return=representation' }, body: JSON.stringify({ ...row, user_id: null }) }),
        'channel post insert',
      );
      return ((await r.json()) as { id: string }[])[0]?.id ?? null;
    },
    async updatePost(id, patch) {
      await ok(await supa(env, `/rest/v1/notifications?id=eq.${q(id)}`, { method: 'PATCH', headers: { prefer: 'return=minimal' }, body: JSON.stringify(patch) }), 'channel post update');
    },
  };
}

export function restNotifyStore(env: Env): NotifyStore {
  return {
    async members(teamId) {
      const r = await ok(await supa(env, `/rest/v1/memberships?select=user_id,role&team_id=eq.${q(teamId)}`), 'members');
      const ms = (await r.json()) as { user_id: string; role: Member['role'] }[];
      const p = await ok(await supa(env, `/rest/v1/notify_prefs?select=*&team_id=eq.${q(teamId)}`), 'prefs');
      const prefs = new Map(((await p.json()) as (Member['prefs'] & { user_id: string })[]).map((x) => [x!.user_id, x]));
      const out: Member[] = [];
      for (const m of ms) {
        // email addresses live in the auth schema, which only the admin API reads
        const u = await supa(env, `/auth/v1/admin/users/${q(m.user_id)}`);
        const email = u.ok ? (((await u.json()) as { email?: string }).email ?? null) : null;
        out.push({ ...m, email, prefs: prefs.get(m.user_id) ?? null });
      }
      return out;
    },
    async insertLink(row) {
      await ok(await supa(env, '/rest/v1/action_links', { method: 'POST', headers: { prefer: 'return=minimal' }, body: JSON.stringify(row) }), 'link insert');
    },
    async insertNotification(row: NotificationRow) {
      const r = await ok(
        await supa(env, '/rest/v1/notifications?on_conflict=team_id,user_id,kind,ref&select=id', { method: 'POST', headers: { prefer: 'resolution=ignore-duplicates,return=representation' }, body: JSON.stringify(row) }),
        'notification insert',
      );
      return ((await r.json()) as { id: string }[])[0]?.id ?? null;
    },
    async dueNotifications(now) {
      // personal email alerts only: channel posts share the table with no person and are never emailed.
      // Held rows are due too, so switching a sender on sends the recent ones (flushWaiting closes old ones).
      const r = await ok(await supa(env, `/rest/v1/notifications?select=*&status=in.(waiting,held)&channel=eq.email&user_id=not.is.null&send_after=lte.${q(now)}&order=send_after&limit=200`), 'due');
      return (await r.json()) as (NotificationRow & { id: string })[];
    },
    async updateNotification(id, patch) {
      await ok(await supa(env, `/rest/v1/notifications?id=eq.${q(id)}`, { method: 'PATCH', headers: { prefer: 'return=minimal' }, body: JSON.stringify(patch) }), 'notification update');
    },
  };
}

/** The email provider. None is chosen yet (owner, 2026-12-16): notifications are recorded as 'held', unless
 *  ALERT_SENDER=simulated switches on the staging sender that records instead of emailing. */
export function senderFrom(env: Record<string, string | undefined>): Sender | null {
  // staging only: proves the whole path (links, quiet hours, the log) with nothing leaving the server
  if (env.ALERT_SENDER?.trim().toLowerCase() === 'simulated') return simulatedSender();
  return null;
}

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS } });

export async function handleAct(request: Request, rawEnv: Env, now = Date.now()): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'POST') return reply(405, { ok: false, reason: 'Open the link from your email.' });
  const env = { ...rawEnv, SUPABASE_URL: rawEnv.SUPABASE_URL?.trim().replace(/\/+$/, ''), SUPABASE_SERVICE_ROLE_KEY: rawEnv.SUPABASE_SERVICE_ROLE_KEY?.trim() };
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return reply(503, { ok: false, reason: 'not configured' });
  try {
    const text = await request.text();
    if (text.length > 1000) return reply(400, { ok: false, reason: 'bad request' });
    const body = JSON.parse(text) as { t?: unknown; op?: unknown };
    const op = body.op === 'approve' || body.op === 'reject' || body.op === 'view' ? body.op : null;
    if (typeof body.t !== 'string' || !op) return reply(400, { ok: false, reason: 'bad request' });
    const r = await act(restActStore(env), body.t, op, now);
    return reply(r.ok ? 200 : r.status, r);
  } catch (e) {
    const reason = String((e as Error)?.message ?? e).replace(/(sb_[a-z]+_|eyJ)[A-Za-z0-9._-]+/g, '[key]').slice(0, 200);
    return reply(500, { ok: false, reason: `Something went wrong: ${reason}` });
  }
}
