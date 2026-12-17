// Supabase provider behind the Backend seam (src/kernel/store.ts): the team's documents in Postgres,
// with roles enforced by row-level security (supabase/migrations). Used by the standalone app when the
// build carries a Supabase config (window.__BACKEND, written by scripts/inject-config.mjs); never in the
// Claude artifact, which keeps its own shared store.
//
// The project URL and publishable (anon) key are public by design: row-level security is the guard.
// The service-role key never goes into the browser or a build.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Backend, RawDoc } from '../store';
import type { KernelEvent } from '../types';
import type { QuoteRequest } from '../portalquote';
import type { ChannelKind, ChannelStatus } from '../alertsettings';
import { KEY_RE, feedUrl, fromRow, newKeyErrors, type FeedKey } from '../feedkeys';

export interface SupabaseConfig {
  url: string;
  key: string;
}

export interface Membership {
  teamId: string;
  teamName: string;
  role: 'viewer' | 'contributor' | 'admin';
}

declare global {
  interface Window {
    __BACKEND?: { supabaseUrl?: string; supabaseKey?: string };
  }
}

/** The Supabase config this build carries, if any. */
export function supabaseConfig(): SupabaseConfig | null {
  const b = typeof window === 'undefined' ? undefined : window.__BACKEND;
  return b?.supabaseUrl && b.supabaseKey ? { url: b.supabaseUrl, key: b.supabaseKey } : null;
}

export function supabaseClient(cfg: SupabaseConfig): SupabaseClient {
  return createClient(cfg.url, cfg.key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
}

/** The teams the signed-in user belongs to, with their role in each. */
export async function memberships(sb: SupabaseClient): Promise<Membership[]> {
  const { data: u } = await sb.auth.getUser();
  if (!u.user) return [];
  const { data, error } = await sb.from('memberships').select('team_id, role, teams(name)').eq('user_id', u.user.id);
  if (error) throw storeError(error);
  return (data ?? []).map((m) => ({
    teamId: m.team_id as string,
    role: m.role as Membership['role'],
    teamName: ((m as { teams?: { name?: string } | null }).teams?.name ?? 'Team') as string,
  }));
}

/** A client portal user (#12): one client organisation of one team, from `client_members`, never `memberships`. */
export interface ClientMembership {
  teamId: string;
  clientId: string;
  displayName: string | null;
}

/** The client organisations the signed-in user may see as a portal user. Row-level security shows a person only their own rows. */
export async function clientMemberships(sb: SupabaseClient): Promise<ClientMembership[]> {
  const { data: u } = await sb.auth.getUser();
  if (!u.user) return [];
  const { data, error } = await sb.from('client_members').select('team_id, client_id, display_name').eq('user_id', u.user.id);
  if (error) throw storeError(error);
  return (data ?? []).map((m) => ({ teamId: m.team_id as string, clientId: m.client_id as string, displayName: (m.display_name as string | null) ?? null }));
}

/** One client's copy of the live event log, oldest first. Only `client_events` is read: a portal user cannot read `docs`. */
export async function clientEvents(sb: SupabaseClient, teamId: string, clientId: string, page = 1000): Promise<KernelEvent[]> {
  const out: KernelEvent[] = [];
  for (let from = 0; ; from += page) {
    const { data, error } = await sb
      .from('client_events')
      .select('data')
      .eq('team_id', teamId)
      .eq('client_id', clientId)
      .order('recorded_at')
      .order('id')
      .range(from, from + page - 1);
    if (error) throw storeError(error);
    const rows = (data ?? []) as { data: KernelEvent | null }[];
    for (const x of rows) if (x.data?.ws === 'live') out.push(x.data);
    if (rows.length < page) return out;
  }
}

/** A portal user asks for a quote (#188): the database function forces the client to their own and checks the request. */
export async function requestPortalQuote(sb: SupabaseClient, teamId: string, request: Omit<QuoteRequest, 'clientId'>): Promise<string> {
  const { data, error } = await sb.rpc('request_portal_quote', { team: teamId, request });
  if (error) throw new Error(error.message);
  return String(data ?? '');
}

/** A portal user accepts or declines the latest version of a quote; an acceptance also creates the order (#188). */
export async function answerPortalQuote(sb: SupabaseClient, teamId: string, quoteId: string, version: number, answer: 'accepted' | 'declined', reason?: string): Promise<string> {
  const { data, error } = await sb.rpc('answer_portal_quote', { team: teamId, quote: quoteId, version, answer, reason: reason?.trim() || null });
  if (error) throw new Error(error.message);
  return String(data ?? '');
}

/** The store errors the kernel and the write queue understand (store.ts, kernel.tsx). */
export function storeError(e: unknown): { code: string; message: string } {
  const err = e as { code?: string; message?: string; status?: number; name?: string };
  const message = err?.message ?? String(e);
  // row-level security refused the write: the kernel shows this as view-only
  if (err?.code === '42501' || err?.status === 401 || err?.status === 403) return { code: 'invalid_argument', message };
  if (err?.status === 429) return { code: 'resource_exhausted', message };
  if (err?.status == null || err.status >= 500 || err?.name === 'TypeError' || /fetch|network/i.test(message)) return { code: 'unavailable', message };
  return { code: err?.code ?? 'unknown', message };
}

const split = (path: string) => {
  const i = path.lastIndexOf('/');
  return { collection: path.slice(0, i), id: path.slice(i + 1) };
};

const PAGE = 1000;

/** A Backend over the docs table, scoped to one team. */
export function supabaseBackend(sb: SupabaseClient, m: Membership, extra: Pick<Backend, 'identity' | 'signOut'> = {}): Backend {
  const team = m.teamId;

  async function load(collection: string): Promise<Map<string, Record<string, unknown>>> {
    const docs = new Map<string, Record<string, unknown>>();
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await sb.from('docs').select('id, data').eq('team_id', team).eq('collection', collection).order('id').range(from, from + PAGE - 1);
      if (error) throw storeError(error);
      for (const r of data ?? []) docs.set(r.id as string, r.data as Record<string, unknown>);
      if (!data || data.length < PAGE) return docs;
    }
  }

  return {
    mode: 'shared',
    ...extra,
    pod: {
      async link(shipmentId, legSeq, hours) {
        const { data, error } = await sb.rpc('create_pod_link', { team, shipment: shipmentId, leg: legSeq, hours });
        if (error) throw new Error(error.message);
        if (typeof data !== 'string' || !data) throw new Error('No link came back.');
        return data;
      },
      async fileUrl(path) {
        // files live under the team's own folder; anything else is refused before asking
        if (!path.startsWith(`${team}/`) || path.split('/').includes('..')) throw new Error('That file is not in this team\'s storage.');
        const { data, error } = await sb.storage.from('pod').createSignedUrl(path, 600);
        if (error || !data?.signedUrl) throw new Error(error?.message ?? 'The file could not be opened.');
        return data.signedUrl;
      },
    },
    feedKeys: {
      async list() {
        const { data, error } = await sb.rpc('feed_keys_list', { team });
        if (error) throw new Error(error.message);
        return ((data ?? []) as Record<string, unknown>[]).map(fromRow).filter((k): k is FeedKey => k !== null);
      },
      async create(k) {
        const errs = newKeyErrors(k);
        if (errs.length) throw new Error(errs.join(' '));
        const { data, error } = await sb.rpc('create_feed_key', { team, name: k.name.trim(), scope: k.scope, client: k.scope === 'client' ? k.client : null, days: k.days });
        if (error) throw new Error(error.message);
        if (typeof data !== 'string' || !KEY_RE.test(data)) throw new Error('No key came back.');
        return data;
      },
      async revoke(id) {
        const { error } = await sb.rpc('revoke_feed_key', { key_id: id });
        if (error) throw new Error(error.message);
      },
      feedUrl(client) {
        const base = supabaseConfig()?.url;
        return base ? feedUrl(base, team, client) : null;
      },
    },
    alerts: {
      async channels() {
        const { data, error } = await sb.rpc('team_channel_status', { team });
        if (error) throw new Error(error.message);
        const rows = (data ?? []) as { kind: string; added_at: string; last_status: string | null; last_at: string | null; last_detail: string | null }[];
        return rows
          .filter((r): r is typeof r & { kind: ChannelKind } => r.kind === 'slack' || r.kind === 'teams')
          .map((r) => ({
            kind: r.kind,
            addedAt: Date.parse(r.added_at),
            last: r.last_status ? { status: r.last_status as NonNullable<ChannelStatus['last']>['status'], at: r.last_at ? Date.parse(r.last_at) : Date.parse(r.added_at), detail: r.last_detail } : null,
          }));
      },
      async setChannel(kind, url) {
        const { error } = await sb.rpc('set_team_channel', { team, kind, url: url === null ? null : url.trim() });
        if (error) throw new Error(error.message);
      },
      async myPrefs() {
        const { data: u } = await sb.auth.getUser();
        if (!u.user) return null;
        const { data, error } = await sb.from('notify_prefs').select('plans, quiet_from, quiet_to, tz').eq('team_id', team).eq('user_id', u.user.id).maybeSingle();
        if (error) throw new Error(error.message);
        if (!data) return null;
        return { plans: data.plans, quietFrom: data.quiet_from, quietTo: data.quiet_to, tz: data.tz };
      },
      async savePrefs(p) {
        const { data: u } = await sb.auth.getUser();
        if (!u.user) throw new Error('Sign in to change your alerts.');
        const row = { team_id: team, user_id: u.user.id, plans: p.plans, quiet_from: p.quietFrom, quiet_to: p.quietTo, tz: p.tz, updated_at: new Date().toISOString() };
        const { error } = await sb.from('notify_prefs').upsert(row, { onConflict: 'team_id,user_id' });
        if (error) throw new Error(error.message);
      },
      async myAlerts(limit) {
        const { data: u } = await sb.auth.getUser();
        if (!u.user) return [];
        const { data, error } = await sb.from('notifications').select('subject, status, created_at, send_after, detail').eq('team_id', team).eq('user_id', u.user.id).order('created_at', { ascending: false }).limit(limit);
        if (error) throw new Error(error.message);
        return (data ?? []).map((r) => ({ subject: r.subject, status: r.status, createdAt: Date.parse(r.created_at), sendAfter: Date.parse(r.send_after), detail: r.detail }));
      },
    },
    subscribe(collection, onDocs, onErr) {
      let docs: Map<string, Record<string, unknown>> | null = null;
      const early: { id: string; data?: Record<string, unknown> }[] = [];
      let timer: ReturnType<typeof setTimeout> | 0 = 0;
      let closed = false;
      const emit = () => {
        if (timer || closed || !docs) return;
        // like the other backends, tell listeners once per burst of changes
        timer = setTimeout(() => {
          timer = 0;
          if (closed || !docs) return;
          const list: RawDoc[] = [...docs].map(([id, data]) => ({ id, data }));
          list.sort((a, b) => (a.id < b.id ? -1 : 1));
          onDocs(list, { fromCache: false });
        }, 0);
      };
      const apply = (c: { id: string; data?: Record<string, unknown> }) => {
        if (!docs) return void early.push(c);
        if (c.data) docs.set(c.id, c.data);
        else docs.delete(c.id);
        emit();
      };
      // Load at once so the screen is not kept waiting, then load again when Postgres confirms the live
      // subscription: anything written between the first load and that moment is picked up then.
      let loads = 0;
      const refresh = () => {
        const n = ++loads;
        load(collection)
          .then((d) => {
            if (closed || n !== loads) return;
            docs = d;
            for (const c of early.splice(0)) apply(c);
            emit();
          })
          .catch((e) => onErr(storeError(e)));
      };
      const channel = sb
        .channel(`docs:${team}:${collection}:${Math.random().toString(36).slice(2)}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'docs', filter: `team_id=eq.${team}` }, (p) => {
          const row = (p.eventType === 'DELETE' ? p.old : p.new) as { collection?: string; id?: string; data?: Record<string, unknown>; team_id?: string };
          if (!row?.id) return;
          // deletes arrive with the key only; the key includes the collection and the team
          if (row.team_id && row.team_id !== team) return;
          if (row.collection !== collection) return;
          apply({ id: row.id, data: p.eventType === 'DELETE' ? undefined : row.data });
        })
        .on('system', {}, (p: { extension?: string; status?: string }) => {
          if (p?.extension === 'postgres_changes' && p.status === 'ok') refresh();
        })
        .subscribe((status, err) => {
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') onErr({ code: 'unavailable', message: err?.message ?? `Live updates ${status.toLowerCase()}` });
        });
      refresh();
      return () => {
        closed = true;
        clearTimeout(timer);
        void sb.removeChannel(channel);
      };
    },
    async set(path, data) {
      const { collection, id } = split(path);
      const row = { team_id: team, collection, id, data };
      // events are append-only: a repeat of the same id is ignored, never an update
      const { error } = await sb.from('docs').upsert(row, { onConflict: 'team_id,collection,id', ignoreDuplicates: collection === 'events' });
      if (error) throw storeError(error);
    },
    async del(path) {
      const { collection, id } = split(path);
      const { error, count } = await sb.from('docs').delete({ count: 'exact' }).eq('team_id', team).eq('collection', collection).eq('id', id);
      if (error) throw storeError(error);
      if (count) return;
      // Nothing deleted: either it was already gone (harmless) or the policy refused it.
      const { data } = await sb.from('docs').select('id').eq('team_id', team).eq('collection', collection).eq('id', id).maybeSingle();
      if (data) throw { code: 'invalid_argument', message: `Not allowed to delete ${path}` };
    },
  };
}
