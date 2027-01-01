// Supabase provider behind the Backend seam (src/kernel/store.ts): the team's documents in Postgres,
// with roles enforced by row-level security (supabase/migrations). Used by the standalone app when the
// build carries a Supabase config (window.__BACKEND, written to /backend-config.js by vite.config.ts); never in the
// Claude artifact, which keeps its own shared store.
//
// The project URL and publishable (anon) key are public by design: row-level security is the guard.
// The service-role key never goes into the browser or a build.
import * as clock from '../clock';
import type { Listing, MarketQuote, MarketRequest } from '../marketplace';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Backend, RawDoc } from '../store';
import type { KernelEvent } from '../types';
import type { QuoteRequest } from '../portalquote';
import type { ChannelKind, ChannelStatus } from '../alertsettings';
import { KEY_RE, feedUrl, fromRow, newKeyErrors, type FeedKey } from '../feedkeys';
import { inviteErrors, readTeamPeople } from '../team';
import { tenderLinkUrl, type TenderLinkRow } from '../tenderlink';
import { sensorIngestUrl, type LinkedDevice, type SensorKey } from '../sensorlinks';
import { rateLinkUrl, type RateLinkRow } from '../raterequest';
import { supplierLinkUrl, type SupplierLinkRow } from '../inbound';
import { commitLinkUrl } from '../supplylink';
import type { SupplyCommitLinkRow } from '../supplyplan';
import type { HookAttempt, HookKind, WebhookRow } from '../webhooks';
import { trackingLinkUrl, type LinkBands, type TrackingLinkRow } from '../tracklink';
import type { PoolStatus, PooledBenchmark } from '../pool';
import type { SharingUse } from '../datasharing';
import { supabaseConfig, type SupabaseConfig } from './backendconfig';
import { clearDocCache, idbCache, stamp, type CachedDoc, type DocCache } from './doccache';

export interface Membership {
  teamId: string;
  teamName: string;
  role: 'viewer' | 'contributor' | 'admin';
  /** the kind of team (#494), read by `teamKind`; absent means a 4PL team */
  teamKind?: import('../teamkind').TeamKind;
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

/**
 * The kind of team (#494), from the team's own row. Read on its own, never inside the memberships query, so sign-in
 * keeps working on a database that does not have the column yet (…_team_kind.sql not applied): any error reads as a
 * 4PL team.
 */
export async function teamKind(sb: SupabaseClient, teamId: string): Promise<import('../teamkind').TeamKind> {
  try {
    const { data, error } = await sb.from('teams').select('kind').eq('id', teamId).maybeSingle();
    return !error && (data as { kind?: unknown } | null)?.kind === 'shipper' ? 'shipper' : '4pl';
  } catch {
    return '4pl';
  }
}

/** Sign-up said no (#495): the sign-in service has sign-up off (the owner's setting), or the database has no
 *  `start_shipper_team` yet. The page says sign-up is not open rather than showing the raw error. */
export const SIGNUP_CLOSED = 'Sign-up is not open yet. Ask the 4PL OS team for an invitation.';
const closed = (m: string) => /sign-up is not open|signup_closed|signups? (are )?not allowed|signup is disabled|signups? disabled|email signups|could not find the function|PGRST202|function [^ ]*start_shipper_team[^ ]* does not exist/i.test(m);

/**
 * Self-serve sign-up (#495), standalone only: email a link that creates the account if it is new. The account is
 * only kept once the link is opened (a verified email); the team is made after that, by `startShipperTeam`.
 */
export async function signUpLink(sb: SupabaseClient, email: string, redirect: string): Promise<void> {
  const { error } = await sb.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: true, emailRedirectTo: redirect } });
  if (error) throw new Error(closed(error.message) ? SIGNUP_CLOSED : error.message);
}

/**
 * A new shipper team with the signed-in person as its admin, on the Free plan (`start_shipper_team`,
 * …_shipper_signup_plans.sql). It never joins an existing team; the database refuses a person already on a team,
 * an unverified email, and too many sign-ups from one address. Returns the team id.
 */
export async function startShipperTeam(sb: SupabaseClient, name: string): Promise<string> {
  const { data, error } = await sb.rpc('start_shipper_team', { team_name: name.trim() });
  if (error) throw new Error(closed(`${error.code ?? ''} ${error.message}`) ? SIGNUP_CLOSED : error.message);
  return data as string;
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
export async function clientEvents(sb: SupabaseClient, teamId: string, clientId: string, page = LOAD_PAGE): Promise<KernelEvent[]> {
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

/** The team's lanes open to a portal user's client, the places on them and the client's name (#380), as the
 *  database sends it: read it with `readPortalReference` (kernel/portalquote.ts). */
export async function portalReference(sb: SupabaseClient, teamId: string): Promise<unknown> {
  const { data, error } = await sb.rpc('portal_reference', { team: teamId });
  if (error) throw new Error(error.message);
  return data;
}

/** Make a consignee tracking link for one live shipment (#382): a team contributor, or the shipment's own client. Returns the token once. */
export async function createTrackingLink(sb: SupabaseClient, teamId: string, shipmentId: string, opts: { expiresAt?: number; bands?: LinkBands } = {}): Promise<string> {
  const { data, error } = await sb.rpc('create_tracking_link', { team: teamId, shipment: shipmentId, expires_at: opts.expiresAt != null ? new Date(opts.expiresAt).toISOString() : null, bands: opts.bands ?? null });
  if (error) throw new Error(error.message);
  if (typeof data !== 'string' || !data) throw new Error('No link came back.');
  return data;
}
/** The portal assistant (#417): a question answered on the server from the client's own copy, or passed to the account
 *  manager. Sent with the client user's own sign-in; the server builds the facts. */
export async function portalAskRequest(sb: SupabaseClient, teamId: string, clientId: string, question: string, op: 'ask' | 'note' = 'ask', url = '/api/portal-ask'): Promise<Record<string, unknown>> {
  const token = (await sb.auth.getSession()).data.session?.access_token;
  if (!token) throw new Error('Your sign-in has expired. Sign in again.');
  let r: Response;
  try {
    r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ op, teamId, clientId, question }) });
  } catch {
    throw new Error('The assistant could not be reached. Check your connection.');
  }
  const body = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (!r.ok) throw new Error(typeof body.message === 'string' ? body.message : r.status === 404 ? 'The assistant is not set up on this server yet.' : `The assistant answered ${r.status}.`);
  return body;
}
/** A client portal user's item custody download (#427), through the custody function with their own sign-in: the
 *  lines that have a record when `line` is left out, otherwise the client-safe record and its digest. */
export async function portalCustody(sb: SupabaseClient, teamId: string, shipmentId: string, line?: number): Promise<{ lines?: { line: number; sku: string; po?: string }[]; record?: Record<string, unknown>; digest?: string }> {
  const { data, error } = await sb.functions.invoke('custody', { body: { team: teamId, shipment: shipmentId, ...(line ? { line } : {}) } });
  if (error) {
    let reason = '';
    try {
      reason = ((await (error as { context?: Response }).context?.json()) as { error?: string })?.error ?? '';
    } catch {
      /* no body */
    }
    throw new Error(reason || (/not found|404|Failed to send/i.test(error.message) ? 'The custody download is not set up on this server yet.' : error.message));
  }
  return (data ?? {}) as { lines?: { line: number; sku: string; po?: string }[]; record?: Record<string, unknown>; digest?: string };
}
/** The tracking links of one shipment, newest first, without their tokens. */
export async function listTrackingLinks(sb: SupabaseClient, teamId: string, shipmentId: string): Promise<TrackingLinkRow[]> {
  const { data, error } = await sb.from('tracking_links').select('id, created_at, expires_at, revoked_at').eq('team_id', teamId).eq('shipment_id', shipmentId).order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map(
    (r): TrackingLinkRow => ({
      id: r.id as string,
      createdAt: Date.parse(r.created_at as string),
      ...(r.expires_at ? { expiresAt: Date.parse(r.expires_at as string) } : {}),
      ...(r.revoked_at ? { revokedAt: Date.parse(r.revoked_at as string) } : {}),
    }),
  );
}
export async function revokeTrackingLink(sb: SupabaseClient, id: string): Promise<void> {
  const { error } = await sb.rpc('revoke_tracking_link', { link: id });
  if (error) throw new Error(error.message);
}
/** The page a tracking link opens, next to the app. */
export const trackingLinkFor = (token: string) => trackingLinkUrl(location.origin + location.pathname.replace(/[^/]*$/, ''), token);

/** A portal user comments on a period of its own shared forecast (#1043): the database function forces the client to
 *  their own and accepts only a series and period of their latest shared draft. A planner then accepts or declines it. */
export async function proposePortalForecast(sb: SupabaseClient, teamId: string, proposal: { proposalId: string; cycle: string; grain: string; key: string; period: string; qty: number; comment: string }): Promise<string> {
  const { data, error } = await sb.rpc('propose_portal_forecast', { team: teamId, proposal });
  if (error) throw new Error(error.message);
  return String(data ?? '');
}

/** A portal user tells the warehouse what is coming (#516): the same reference again corrects the notice until it is
 *  counted in. The database function forces the client to their own. `sendId` makes a repeat harmless. */
export async function sendPortalNotice(sb: SupabaseClient, teamId: string, notice: { sendId: string; ref: string; expectedAt: number; lines: { sku: string; pallets: number; units: number }[] }): Promise<string> {
  const { data, error } = await sb.rpc('send_portal_notice', { team: teamId, notice });
  if (error) throw new Error(error.message);
  return String(data ?? '');
}
/** A portal user asks the warehouse to send goods out (#516). It moves nothing until the warehouse makes a pick list. */
export async function requestPortalDispatch(sb: SupabaseClient, teamId: string, request: { requestId: string; orderRef: string; wantedAt: number; note?: string; lines: { sku: string; units: number }[] }): Promise<string> {
  const { data, error } = await sb.rpc('request_portal_dispatch', { team: teamId, request });
  if (error) throw new Error(error.message);
  return String(data ?? '');
}

/** A portal user accepts or declines the latest version of a quote; an acceptance also creates the order (#188). */
export async function answerPortalQuote(sb: SupabaseClient, teamId: string, quoteId: string, version: number, answer: 'accepted' | 'declined', reason?: string): Promise<string> {
  const { data, error } = await sb.rpc('answer_portal_quote', { team: teamId, quote: quoteId, version, answer, reason: reason?.trim() || null });
  if (error) throw new Error(error.message);
  return String(data ?? '');
}

const MAPPED = new Set(['invalid_argument', 'resource_exhausted', 'unavailable', 'unknown']);

/** The store errors the kernel and the write queue understand (store.ts, kernel.tsx). */
export function storeError(e: unknown): { code: string; message: string } {
  const err = e as { code?: string; message?: string; status?: number; name?: string };
  const message = err?.message ?? String(e);
  // already one of ours (a load throws a mapped error and subscribe maps it again): keep it, or a refusal
  // would read as unavailable and be tried again
  if (err?.status == null && err?.code && MAPPED.has(err.code)) return { code: err.code, message };
  // row-level security refused the write: the kernel shows this as view-only
  if (err?.code === '42501' || err?.status === 401 || err?.status === 403) return { code: 'invalid_argument', message };
  if (err?.status === 429) return { code: 'resource_exhausted', message };
  // the statement ran past the role's time limit: the store is up but too busy for this request just now
  if (err?.code === STATEMENT_TIMEOUT) return { code: 'unavailable', message };
  if (err?.status == null || err.status >= 500 || err?.name === 'TypeError' || /fetch|network/i.test(message)) return { code: 'unavailable', message };
  return { code: err?.code ?? 'unknown', message };
}

const split = (path: string) => {
  const i = path.lastIndexOf('/');
  return { collection: path.slice(0, i), id: path.slice(i + 1) };
};

/** Rows per request when loading a collection. Each event document is a whole batch of events (8.7 KB on
 * average, up to 35 KB), and Postgres cancels a request after 8 seconds (the `authenticated` role's
 * statement_timeout). A 1,000-row page of the events collection (about 9.5 MB) ran past that on Dec 18, 2026
 * right after a burst of writes (#274). A page of 200 is under 2 MB. */
export const LOAD_PAGE = 200;
/** The smallest page a load falls back to when a page still runs past the time limit. */
export const MIN_PAGE = 10;
/** Postgres: canceling statement due to statement timeout. */
const STATEMENT_TIMEOUT = '57014';
/** How long to wait before loading again after a failed load: 1 s, 2 s, 4 s and so on, up to 30 s. */
export const retryDelay = (attempt: number) => Math.min(30_000, 1000 * 2 ** attempt);
/** Store errors worth trying again: the store did not answer, or was too busy. A refusal is not. */
export const retryable = (code: string) => code === 'unavailable' || code === 'resource_exhausted';

/** Every document of one collection, in id order, a page at a time. Pages follow the last id read (not an
 * offset), so each request is one short index range however large the collection grows. A page that runs past
 * the time limit is asked for again at half the size, down to MIN_PAGE. */
export async function loadCollection(sb: SupabaseClient, team: string, collection: string, page = LOAD_PAGE): Promise<Map<string, Record<string, unknown>>> {
  const docs = new Map<string, Record<string, unknown>>();
  let after: string | null = null;
  for (;;) {
    let q = sb.from('docs').select('id, data').eq('team_id', team).eq('collection', collection);
    if (after !== null) q = q.gt('id', after);
    const { data, error } = await q.order('id').limit(page);
    if (error) {
      if ((error as { code?: string }).code === STATEMENT_TIMEOUT && page > MIN_PAGE) {
        page = Math.max(MIN_PAGE, Math.floor(page / 2));
        continue;
      }
      throw storeError(error);
    }
    const rows = (data ?? []) as { id: string; data: Record<string, unknown> }[];
    for (const r of rows) docs.set(r.id, r.data);
    if (rows.length < page) return docs;
    after = rows[rows.length - 1].id;
  }
}

/** Ids per request when fetching documents by id. Event documents average about 21 KB of JSON (1,403 of them made
 * 29 MB on Dec 19, 2026), so 40 is under 1 MB a request, well inside the 8-second time limit. */
export const FETCH_CHUNK = 40;
/** Requests in flight at once when fetching documents by id. */
export const FETCH_PARALLEL = 4;
/** Rows per request when listing a collection's ids (no document bodies, so a page is small). */
export const LIST_PAGE = 1000;

/** Which documents one collection holds and when each last changed (id to `stamp(updated_at)`), without their
 * bodies: a short index range per page, however large the documents are. */
export async function listCollection(sb: SupabaseClient, team: string, collection: string, page = LIST_PAGE): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  let after: string | null = null;
  for (;;) {
    let q = sb.from('docs').select('id, updated_at').eq('team_id', team).eq('collection', collection);
    if (after !== null) q = q.gt('id', after);
    const { data, error } = await q.order('id').limit(page);
    if (error) throw storeError(error);
    const rows = (data ?? []) as { id: string; updated_at: string }[];
    for (const r of rows) out.set(r.id, stamp(r.updated_at));
    // the server may cap a page below what was asked for: only an empty page ends the list for sure
    if (!rows.length) return out;
    after = rows[rows.length - 1].id;
  }
}

/** The documents with these ids, a few requests at a time. A request that runs past the time limit is split in
 * two and asked again. `onFetched` is told the running count as requests come back. */
export async function fetchDocs(
  sb: SupabaseClient,
  team: string,
  collection: string,
  ids: string[],
  onFetched?: (n: number) => void,
  opts: { chunk?: number; parallel?: number } = {},
): Promise<CachedDoc[]> {
  const size = opts.chunk ?? FETCH_CHUNK;
  const todo: string[][] = [];
  for (let i = 0; i < ids.length; i += size) todo.push(ids.slice(i, i + size));
  const out: CachedDoc[] = [];
  let asked = 0;
  const one = async (chunk: string[]): Promise<void> => {
    const { data, error } = await sb.from('docs').select('id, data, updated_at').eq('team_id', team).eq('collection', collection).in('id', chunk);
    if (error) {
      if ((error as { code?: string }).code === STATEMENT_TIMEOUT && chunk.length > 1) {
        const half = Math.ceil(chunk.length / 2);
        await one(chunk.slice(0, half));
        await one(chunk.slice(half));
        return;
      }
      throw storeError(error);
    }
    for (const r of (data ?? []) as { id: string; data: Record<string, unknown>; updated_at: string }[]) out.push({ id: r.id, data: r.data, at: stamp(r.updated_at) });
    asked += chunk.length;
    onFetched?.(asked);
  };
  const worker = async () => {
    for (let c = todo.shift(); c; c = todo.shift()) await one(c);
  };
  await Promise.all(Array.from({ length: Math.min(opts.parallel ?? FETCH_PARALLEL, todo.length) }, worker));
  return out;
}

/** What one load changed: the documents to set and the ids that are gone from the store. */
export interface SyncResult {
  put: CachedDoc[];
  gone: string[];
  /** How many documents the store holds now. */
  total: number;
}

/** Bring a copy of one collection up to date: list ids and change times, fetch only what is new or changed, and
 * name what is gone. With an empty copy this is a full load, fetched in parallel. */
export async function syncCollection(
  sb: SupabaseClient,
  team: string,
  collection: string,
  have: ReadonlyMap<string, { at: string }>,
  onProgress?: (fetched: number, toFetch: number) => void,
): Promise<SyncResult> {
  const server = await listCollection(sb, team, collection);
  const need: string[] = [];
  for (const [id, at] of server) if (have.get(id)?.at !== at) need.push(id);
  const gone: string[] = [];
  for (const id of have.keys()) if (!server.has(id)) gone.push(id);
  onProgress?.(0, need.length);
  const put = need.length ? await fetchDocs(sb, team, collection, need, (n) => onProgress?.(n, need.length)) : [];
  return { put, gone, total: server.size };
}

export interface SupabaseBackendOptions {
  /** How long to wait before the next load after a failed one (tests shorten it). */
  retryDelay?: (attempt: number) => number;
  /** A copy of the team's documents in this browser (#368). Default: none. SignIn passes `idbCache(user:team)`. */
  cache?: DocCache | null;
}

/** The browser copy for one signed-in person and team, or null where the browser has no IndexedDB. */
export const browserCache = (userId: string, teamId: string) => idbCache(`${userId}:${teamId}`);
export { clearDocCache, supabaseConfig };
export type { SupabaseConfig };

/** A Backend over the docs table, scoped to one team. */
export function supabaseBackend(sb: SupabaseClient, m: Membership, extra: Pick<Backend, 'identity' | 'signOut'> = {}, opts: SupabaseBackendOptions = {}): Backend {
  const team = m.teamId;
  const wait = opts.retryDelay ?? retryDelay;
  const cache = opts.cache ?? null;

  return {
    mode: 'shared',
    guardsSharedLimit: true, // guard_shared_limit and admin_event_types (migrations 20261227130000, 20270101090000)
    ...(m.teamKind ? { teamKind: m.teamKind } : {}),
    ...extra,
    marketplace: {
      async listings() {
        const { data, error } = await sb.from('market_listings').select('team_id, listing, active');
        if (error) throw new Error(error.message);
        return (data ?? []).map((r) => ({ ...(r.listing as Listing), active: !!r.active, mine: r.team_id === team }));
      },
      async setListing(l) {
        const { error } = await sb.rpc('market_set_listing', { team, listing: l });
        if (error) throw new Error(error.message);
      },
      async post(r, tax, company) {
        const { error } = await sb.rpc('market_post_request', { team, request: r, tax, company });
        if (error) throw new Error(error.message);
      },
      async close(requestId) {
        const { error } = await sb.rpc('market_close_request', { team, request: requestId });
        if (error) throw new Error(error.message);
      },
      async forUs() {
        const { data, error } = await sb.from('market_requests').select('id, request, created_at').neq('team_id', team).eq('status', 'open').order('created_at', { ascending: false });
        if (error) throw new Error(error.message);
        return (data ?? []).map((r) => ({ ...(r.request as MarketRequest), id: r.id as string, at: Date.parse(r.created_at as string) }));
      },
      async ourQuotes() {
        const { data, error } = await sb.from('market_quotes').select('id, request_id, provider, lines, note, valid_to, version, created_at').eq('team_id', team);
        if (error) throw new Error(error.message);
        return (data ?? []).map((r): MarketQuote => ({ id: r.id as string, requestId: r.request_id as string, provider: r.provider as string, lines: r.lines as MarketQuote['lines'], ...(r.note ? { note: r.note as string } : {}), validTo: Date.parse(r.valid_to as string), version: Number(r.version), at: Date.parse(r.created_at as string) }));
      },
      async quote(requestId, lines, note, validDays) {
        const { error } = await sb.rpc('market_quote', { team, request: requestId, lines, note, valid_days: validDays });
        if (error) throw new Error(error.message);
      },
    },
    async marketGate(tax, company) {
      const { data, error } = await sb.rpc('market_gate', { team, tax, company });
      if (error) throw new Error(error.message);
      const r = (data ?? {}) as { open?: boolean; reason?: string };
      return r.open === false ? { open: false, reason: 'managed' } : { open: true };
    },
    // the team's members, for @mentions in notes (#379): every member may read their team's memberships rows. Emails
    // are not readable from the browser, so a member with no display name is told apart by role and a piece of their id.
    async members() {
      const { data, error } = await sb.from('memberships').select('user_id, role, display_name').eq('team_id', team);
      if (error) throw storeError(error);
      return (data ?? []).map((r) => {
        const id = r.user_id as string;
        const role = r.role as 'viewer' | 'contributor' | 'admin';
        return { id, name: ((r.display_name as string | null) ?? '').trim() || `Team member (${role}, ${id.slice(0, 6)})`, role };
      });
    },
    pod: {
      async link(shipmentId, legSeq, hours, stage) {
        // the stage is sent only for a pickup link (#827), so a delivery link is made the same way as before it
        const { data, error } = await sb.rpc('create_pod_link', { team, shipment: shipmentId, leg: legSeq, hours, ...(stage === 'pickup' ? { stage } : {}) });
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
    tenderLinks: {
      async create(tenderId, view) {
        const { data, error } = await sb.rpc('create_tender_link', { team, tender: tenderId, view });
        if (error) throw new Error(error.message);
        if (typeof data !== 'string' || !data) throw new Error('No link came back.');
        return data;
      },
      async list(tenderIds) {
        if (!tenderIds.length) return [];
        const { data, error } = await sb.from('tender_links').select('tender_id, created_at, expires_at, answer, answered_at, times_sent').eq('team_id', team).in('tender_id', tenderIds).order('created_at', { ascending: false });
        if (error) throw new Error(error.message);
        return (data ?? []).map(
          (r): TenderLinkRow => ({
            tenderId: r.tender_id as string,
            createdAt: Date.parse(r.created_at as string),
            expiresAt: Date.parse(r.expires_at as string),
            ...(r.answer ? { answer: r.answer as 'accepted' | 'rejected' } : {}),
            ...(r.answered_at ? { answeredAt: Date.parse(r.answered_at as string) } : {}),
            timesSent: (r.times_sent as number) ?? 0,
          }),
        );
      },
      url: (token) => tenderLinkUrl(location.origin + location.pathname.replace(/[^/]*$/, ''), token),
    },
    supplierLinks: {
      async create(poId, days) {
        const { data, error } = await sb.rpc('create_supplier_link', { team, po: poId, days: days ?? 14 });
        if (error) throw new Error(error.message);
        if (typeof data !== 'string' || !data) throw new Error('No link came back.');
        return data;
      },
      async revoke(poId) {
        const { error } = await sb.rpc('revoke_supplier_link', { team, po: poId });
        if (error) throw new Error(error.message);
      },
      async list(poId) {
        let q = sb.from('supplier_links').select('po_id, created_at, expires_at, revoked_at, answers, last_answer_at').eq('team_id', team);
        if (poId) q = q.eq('po_id', poId);
        const { data, error } = await q.order('created_at', { ascending: false });
        if (error) throw new Error(error.message);
        return (data ?? []).map(
          (r): SupplierLinkRow => ({
            poId: r.po_id as string,
            createdAt: Date.parse(r.created_at as string),
            expiresAt: Date.parse(r.expires_at as string),
            ...(r.revoked_at ? { revokedAt: Date.parse(r.revoked_at as string) } : {}),
            answers: Number(r.answers ?? 0),
            ...(r.last_answer_at ? { lastAnswerAt: Date.parse(r.last_answer_at as string) } : {}),
          }),
        );
      },
      url: (token) => supplierLinkUrl(location.origin + location.pathname.replace(/[^/]*$/, ''), token),
    },
    supplyCommitLinks: {
      async create({ supplier, cycle, grain, asks, days }) {
        const { data, error } = await sb.rpc('create_supply_commit_link', { team, supplier, cycle, grain, asks, days: days ?? 14 });
        if (error) throw new Error(error.message);
        if (typeof data !== 'string' || !data) throw new Error('No link came back.');
        return data;
      },
      async revoke({ supplier, cycle, grain }) {
        const { error } = await sb.rpc('revoke_supply_commit_link', { team, supplier, cycle, grain });
        if (error) throw new Error(error.message);
      },
      async list() {
        const { data, error } = await sb.from('supply_commit_links').select('supplier, cycle, grain, created_at, expires_at, revoked_at, answers, last_answer_at').eq('team_id', team).order('created_at', { ascending: false });
        if (error) throw new Error(error.message);
        return (data ?? []).map(
          (r): SupplyCommitLinkRow => ({
            supplier: r.supplier as string,
            cycle: r.cycle as string,
            grain: r.grain === 'week' ? 'week' : 'month',
            createdAt: Date.parse(r.created_at as string),
            expiresAt: Date.parse(r.expires_at as string),
            ...(r.revoked_at ? { revokedAt: Date.parse(r.revoked_at as string) } : {}),
            answers: Number(r.answers ?? 0),
            ...(r.last_answer_at ? { lastAnswerAt: Date.parse(r.last_answer_at as string) } : {}),
          }),
        );
      },
      url: (token) => commitLinkUrl(location.origin + location.pathname.replace(/[^/]*$/, ''), token),
    },
    sensors: {
      async listKeys() {
        const { data, error } = await sb.rpc('sensor_keys_list', { team });
        if (error) throw new Error(error.message);
        return ((data ?? []) as Record<string, unknown>[]).map(
          (r): SensorKey => ({
            id: r.id as string,
            name: r.name as string,
            createdAt: Date.parse(r.created_at as string),
            ...(r.last_used_at ? { lastUsedAt: Date.parse(r.last_used_at as string) } : {}),
            ...(r.revoked_at ? { revokedAt: Date.parse(r.revoked_at as string) } : {}),
          }),
        );
      },
      async createKey(name) {
        const { data, error } = await sb.rpc('create_sensor_key', { team, name: name.trim() });
        if (error) throw new Error(error.message);
        if (typeof data !== 'string' || !data.startsWith('sk_')) throw new Error('No key came back.');
        return data;
      },
      async revokeKey(id) {
        const { error } = await sb.rpc('revoke_sensor_key', { key_id: id });
        if (error) throw new Error(error.message);
      },
      async devices(shipmentId) {
        let q = sb.from('sensor_devices').select('device_id, shipment_id, linked_at').eq('team_id', team);
        if (shipmentId) q = q.eq('shipment_id', shipmentId);
        const { data, error } = await q.order('linked_at', { ascending: false });
        if (error) throw new Error(error.message);
        return (data ?? []).map((r): LinkedDevice => ({ deviceId: r.device_id as string, shipmentId: r.shipment_id as string, linkedAt: Date.parse(r.linked_at as string) }));
      },
      async link(device, shipmentId) {
        const { error } = await sb.rpc('link_sensor', { team, device: device.trim(), shipment: shipmentId });
        if (error) throw new Error(error.message);
      },
      async unlink(device) {
        const { error } = await sb.rpc('unlink_sensor', { team, device });
        if (error) throw new Error(error.message);
      },
      ingestUrl() {
        const base = supabaseConfig()?.url;
        return base ? sensorIngestUrl(base) : null;
      },
    },
    pool: {
      async contribute(batch) {
        const { data, error } = await sb.rpc('pool_contribute', { team, batch });
        if (error) throw new Error(error.message);
        return Number(data) || 0;
      },
      async withdraw() {
        const { data, error } = await sb.rpc('pool_withdraw', { team });
        if (error) throw new Error(error.message);
        return Number(data) || 0;
      },
      async status() {
        const { data, error } = await sb.rpc('pool_status', { team });
        if (error) throw new Error(error.message);
        const t = (v: unknown) => (typeof v === 'string' && v ? Date.parse(v) : undefined);
        return ((data ?? []) as Record<string, unknown>[]).map((r) => {
          const s: PoolStatus = { use: r.use as SharingUse, rowsHeld: Number(r.rows_held) || 0 };
          const c = t(r.consented_from), a = t(r.contributed_at), w = t(r.withdrawn_at);
          if (c) s.consentedFrom = c;
          if (a) s.contributedAt = a;
          if (w) s.withdrawnAt = w;
          return s;
        });
      },
      async benchmarks() {
        const { data, error } = await sb.rpc('pool_benchmarks');
        if (error) throw new Error(error.message);
        return ((data ?? []) as Record<string, unknown>[]).map(
          (r): PooledBenchmark => ({
            mode: r.mode as PooledBenchmark['mode'],
            from: String(r.from_region ?? ''),
            to: String(r.to_region ?? ''),
            unit: String(r.unit ?? ''),
            week: String(r.week),
            teams: Number(r.teams) || 0,
            prices: Number(r.prices) || 0,
            priceInr: Number(r.price_inr) || 0,
            lowInr: Number(r.low_inr) || 0,
            highInr: Number(r.high_inr) || 0,
          }),
        );
      },
    },
    rateLinks: {
      async create(requestId, partyId, view) {
        const { data, error } = await sb.rpc('create_rate_request_link', { team, request: requestId, party: partyId, view });
        if (error) throw new Error(error.message);
        if (typeof data !== 'string' || !data) throw new Error('No link came back.');
        return data;
      },
      async list(requestId) {
        const { data, error } = await sb.from('rate_request_links').select('request_id, week, party_id, created_at, expires_at, answered_at').eq('team_id', team).eq('request_id', requestId).order('created_at', { ascending: false });
        if (error) throw new Error(error.message);
        return (data ?? []).map(
          (r): RateLinkRow => ({
            requestId: r.request_id as string,
            week: String(r.week),
            partyId: r.party_id as string,
            createdAt: Date.parse(r.created_at as string),
            expiresAt: Date.parse(r.expires_at as string),
            ...(r.answered_at ? { answeredAt: Date.parse(r.answered_at as string) } : {}),
          }),
        );
      },
      url: (token) => rateLinkUrl(location.origin + location.pathname.replace(/[^/]*$/, ''), token),
    },
    webhooks: {
      async list() {
        const { data, error } = await sb.from('webhooks').select('id, client_id, url, kinds, created_at, failures, paused_at, paused_reason').eq('team_id', team).order('created_at');
        if (error) throw new Error(error.message);
        return (data ?? []).map(
          (w): WebhookRow => ({
            id: w.id as string,
            clientId: w.client_id as string,
            url: w.url as string,
            kinds: w.kinds as HookKind[],
            createdAt: Date.parse(w.created_at as string),
            failures: (w.failures as number) ?? 0,
            ...(w.paused_at ? { pausedAt: Date.parse(w.paused_at as string), pausedReason: (w.paused_reason as string) ?? '' } : {}),
          }),
        );
      },
      async create(clientId, url, kinds) {
        const { data, error } = await sb.rpc('create_webhook', { team, client: clientId, url: url.trim(), kinds });
        if (error) throw new Error(error.message);
        const d = data as { id?: string; secret?: string } | null;
        if (!d?.id || !d.secret) throw new Error('No webhook came back.');
        return { id: d.id, secret: d.secret };
      },
      async update(id, change) {
        const { error } = await sb.rpc('update_webhook', { hook: id, kinds: change.kinds ?? null, resume: !!change.resume });
        if (error) throw new Error(error.message);
      },
      async remove(id) {
        const { error } = await sb.rpc('delete_webhook', { hook: id });
        if (error) throw new Error(error.message);
      },
      async attempts(limit = 30) {
        const { data, error } = await sb.from('webhook_attempts').select('webhook_id, delivery_id, at, code, error, ms').eq('team_id', team).order('at', { ascending: false }).limit(limit);
        if (error) throw new Error(error.message);
        return (data ?? []).map(
          (a): HookAttempt => ({
            webhookId: a.webhook_id as string,
            deliveryId: a.delivery_id as string,
            at: Date.parse(a.at as string),
            ...(a.code != null ? { code: a.code as number } : {}),
            ...(a.error ? { error: a.error as string } : {}),
            ms: (a.ms as number) ?? 0,
          }),
        );
      },
    },
    trackingLinks: {
      create: (shipmentId, opts) => createTrackingLink(sb, team, shipmentId, opts),
      list: (shipmentId) => listTrackingLinks(sb, team, shipmentId),
      revoke: (id) => revokeTrackingLink(sb, id),
      url: trackingLinkFor,
    },
    team: {
      async people() {
        const { data, error } = await sb.rpc('team_people', { team });
        if (error) throw new Error(error.message);
        return readTeamPeople(data);
      },
      async invite(x) {
        const errs = inviteErrors(x);
        if (errs.length) throw new Error(errs.join(' '));
        // the Edge Function checks the admin by calling invite_person as them, then sends Supabase Auth's invitation
        const { data, error } = await sb.functions.invoke('team', { body: { team, email: x.email.trim().toLowerCase(), role: x.role ?? null, clientId: x.clientId ?? null, redirectTo: location.origin + location.pathname } });
        if (error) {
          const ctx = (error as { context?: Response }).context;
          let reason = '';
          try {
            reason = ((await ctx?.json()) as { reason?: string })?.reason ?? '';
          } catch {
            /* no body */
          }
          throw new Error(reason || (/not found|404|Failed to send/i.test(error.message) ? 'Inviting by email needs the team function deployed (README "Team").' : error.message));
        }
        const r = (data as { result?: string } | null)?.result;
        if (r !== 'added' && r !== 'invited') throw new Error('No answer came back.');
        return r;
      },
      async setRole(userId, role) {
        const { error } = await sb.rpc('set_member_role', { team, member: userId, role });
        if (error) throw new Error(error.message);
      },
      async remove(userId) {
        const { error } = await sb.rpc('remove_person', { team, person: userId });
        if (error) throw new Error(error.message);
      },
      async cancelInvite(email) {
        const { error } = await sb.rpc('cancel_invite', { team, email });
        if (error) throw new Error(error.message);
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
        // select * so this still reads before the radar column's migration is applied; absent means on
        const { data, error } = await sb.from('notify_prefs').select('*').eq('team_id', team).eq('user_id', u.user.id).maybeSingle();
        if (error) throw new Error(error.message);
        if (!data) return null;
        return { plans: data.plans, radar: data.radar ?? true, quietFrom: data.quiet_from, quietTo: data.quiet_to, tz: data.tz };
      },
      async savePrefs(p) {
        const { data: u } = await sb.auth.getUser();
        if (!u.user) throw new Error('Sign in to change your alerts.');
        const row = { team_id: team, user_id: u.user.id, plans: p.plans, radar: p.radar, quiet_from: p.quietFrom, quiet_to: p.quietTo, tz: p.tz, updated_at: new Date(clock.now()).toISOString() };
        const { error } = await sb.from('notify_prefs').upsert(row, { onConflict: 'team_id,user_id' });
        if (error && /radar/.test(error.message)) {
          // the radar column's migration is not applied yet: save the rest rather than refuse the change
          const { radar: _radar, ...rest } = row;
          const retry = await sb.from('notify_prefs').upsert(rest, { onConflict: 'team_id,user_id' });
          if (retry.error) throw new Error(retry.error.message);
        } else if (error) throw new Error(error.message);
      },
      async myAlerts(limit) {
        const { data: u } = await sb.auth.getUser();
        if (!u.user) return [];
        const { data, error } = await sb.from('notifications').select('id, kind, ref, subject, status, created_at, send_after, detail').eq('team_id', team).eq('user_id', u.user.id).order('created_at', { ascending: false }).limit(limit);
        if (error) throw new Error(error.message);
        return (data ?? []).map((r) => ({ id: r.id, kind: r.kind, ref: r.ref, subject: r.subject, status: r.status, createdAt: Date.parse(r.created_at), sendAfter: Date.parse(r.send_after), detail: r.detail }));
      },
    },
    subscribe(collection, onDocs, onErr, onProgress) {
      // What the screen sees, with each document's change time. Null until the browser copy or the first load is in.
      let docs: Map<string, { data: Record<string, unknown>; at: string }> | null = null;
      // false while the screen shows the browser copy and the store has not yet confirmed it (#368)
      let confirmed = false;
      const early: { id: string; data?: Record<string, unknown>; at: string }[] = [];
      // ids that live updates changed while a load was running: the load must not undo them
      let touched: Set<string> | null = null;
      let timer: ReturnType<typeof setTimeout> | 0 = 0;
      let closed = false;
      const emit = () => {
        if (timer || closed || !docs) return;
        // like the other backends, tell listeners once per burst of changes
        timer = setTimeout(() => {
          timer = 0;
          if (closed || !docs) return;
          const list: RawDoc[] = [...docs].map(([id, d]) => ({ id, data: d.data }));
          list.sort((a, b) => (a.id < b.id ? -1 : 1));
          onDocs(list, { fromCache: !confirmed });
        }, 0);
      };
      // live changes go into the browser copy too, a burst at a time
      let cachePut = new Map<string, CachedDoc>();
      let cacheDel = new Set<string>();
      let cacheTimer: ReturnType<typeof setTimeout> | 0 = 0;
      const saveSoon = () => {
        if (!cache || cacheTimer) return;
        cacheTimer = setTimeout(() => {
          cacheTimer = 0;
          const put = [...cachePut.values()];
          const del = [...cacheDel];
          cachePut = new Map();
          cacheDel = new Set();
          void cache.write(collection, { put, del });
        }, 1000);
      };
      const apply = (c: { id: string; data?: Record<string, unknown>; at: string }) => {
        if (!docs) return void early.push(c);
        touched?.add(c.id);
        if (c.data) {
          docs.set(c.id, { data: c.data, at: c.at });
          cachePut.set(c.id, { id: c.id, data: c.data, at: c.at });
          cacheDel.delete(c.id);
        } else {
          docs.delete(c.id);
          cacheDel.add(c.id);
          cachePut.delete(c.id);
        }
        if (confirmed) saveSoon();
        emit();
      };
      // Show the browser copy at once where there is one; the first load then fetches only what changed since.
      // A copy that takes more than 3 seconds to read is skipped and the load goes ahead without it.
      let copySaved = false;
      const cached = cache
        ? Promise.race([cache.read(collection), new Promise<null>((r) => setTimeout(() => r(null), 3000))]).then(
            (list) => {
              if (closed || docs || !list) return;
              copySaved = true;
              docs = new Map(list.map((d) => [d.id, { data: d.data, at: d.at }]));
              for (const c of early.splice(0)) apply(c);
              emit();
            },
            () => {},
          )
        : Promise.resolve();
      // Load at once so the screen is not kept waiting, then load again when Postgres confirms the live
      // subscription: anything written between the first load and that moment is picked up then. A load asked for
      // while one runs waits for it and then runs once (it used to start over and throw the first one away), and
      // after the first, a load fetches only documents that are new or changed.
      // A load that fails because the store did not answer or was busy is tried again after a growing wait
      // (#274); the kernel shows the error meanwhile and clears it when a load comes back.
      let running = false;
      let again = false;
      let failures = 0;
      let retry: ReturnType<typeof setTimeout> | 0 = 0;
      const refresh = () => {
        clearTimeout(retry);
        retry = 0;
        if (running) return void (again = true);
        running = true;
        again = false;
        void cached
          .then(async () => {
            if (closed) return;
            touched = new Set();
            const have = new Map(docs ?? []);
            const r = await syncCollection(sb, team, collection, have, confirmed || docs ? undefined : onProgress);
            if (closed) return;
            failures = 0;
            const t = touched;
            touched = null;
            if (!docs) docs = new Map();
            for (const d of r.put) if (!t.has(d.id)) docs.set(d.id, { data: d.data, at: d.at });
            for (const id of r.gone) if (!t.has(id)) docs.delete(id);
            for (const c of early.splice(0)) apply(c);
            confirmed = true;
            emit();
            if (cache) {
              const put = r.put.filter((d) => !t.has(d.id));
              const gone = r.gone.filter((id) => !t.has(id));
              if (!copySaved) {
                // the first full copy: everything the screen now holds, live changes included
                clearTimeout(cacheTimer);
                cacheTimer = 0;
                cachePut = new Map();
                cacheDel = new Set();
                copySaved = true;
                void cache.write(collection, { all: [...docs].map(([id, d]) => ({ id, data: d.data, at: d.at })) });
              } else {
                for (const d of put) cachePut.set(d.id, d);
                for (const id of gone) cacheDel.add(id);
                if (cachePut.size || cacheDel.size) saveSoon();
              }
            }
          })
          .catch((e) => {
            touched = null;
            if (closed) return;
            const err = storeError(e);
            const retryIt = retryable(err.code);
            onErr({ ...err, retrying: retryIt });
            if (retryIt) retry = setTimeout(refresh, wait(failures++));
          })
          .finally(() => {
            running = false;
            if (again && !closed && !retry) refresh();
          });
      };
      const channel = sb
        .channel(`docs:${team}:${collection}:${Math.random().toString(36).slice(2)}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'docs', filter: `team_id=eq.${team}` }, (p) => {
          const row = (p.eventType === 'DELETE' ? p.old : p.new) as { collection?: string; id?: string; data?: Record<string, unknown>; team_id?: string; updated_at?: string };
          if (!row?.id) return;
          // deletes arrive with the key only; the key includes the collection and the team
          if (row.team_id && row.team_id !== team) return;
          if (row.collection !== collection) return;
          apply({ id: row.id, data: p.eventType === 'DELETE' ? undefined : row.data, at: stamp(row.updated_at) });
        })
        .on('system', {}, (p: { extension?: string; status?: string }) => {
          if (p?.extension === 'postgres_changes' && p.status === 'ok') refresh();
        })
        .subscribe((status, err) => {
          // the realtime client joins the channel again by itself, and a load follows when it does
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') onErr({ code: 'unavailable', message: err?.message ?? `Live updates ${status.toLowerCase()}`, retrying: true });
        });
      refresh();
      return () => {
        closed = true;
        clearTimeout(timer);
        clearTimeout(retry);
        if (cacheTimer && cache) {
          // keep the last burst of live changes
          clearTimeout(cacheTimer);
          void cache.write(collection, { put: [...cachePut.values()], del: [...cacheDel] });
        }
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
