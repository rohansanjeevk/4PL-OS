// The "feed" Edge Function (issue #37): a team's live figures as flat tables for Power BI or a client's
// warehouse. The tables come from src/kernel/feed.ts, which builds them with the app's own metric definitions.
//
//   GET /functions/v1/feed?team=<id>&from=2026-11-01&to=2026-12-01[&client=KES][&mode=ocean][&scope=client]
//       [&table=shipments][&format=csv]
//   Authorization: Bearer <the caller's Supabase access token>
//
// Everything is read with the caller's own sign-in, so row-level security decides what they may see and the
// function holds no key of its own beyond the public one:
//   - a team admin gets every table, money included; any other member gets them without money;
//   - a client portal user gets their own client's feed, from the client-safe copy of the log (client_events);
//   - a team member may ask for that client feed too (`scope=client&client=…`), to see what a client would get.
// Only the live workspace is ever read. Nothing is written.
import { buildFeed, clientBook, tablesFor, teamBook, toCsv, TABLE_NAMES, type FeedScope, type TableName } from '../../src/kernel/feed';
import { project } from '../../src/kernel/projector';
import type { RawDoc } from '../../src/kernel/store';
import type { KernelEvent, Mode } from '../../src/kernel/types';
import { archivedEvents, holdTeam, loadClientEvents, loadTeamDocs, releaseTeam, withLiveTeam, type SupabaseRead } from '../read/live';

export interface FeedEnv {
  SUPABASE_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
  /** the name Supabase gives the public key inside its own functions */
  SUPABASE_ANON_KEY?: string;
}

/** Where the feed reads from; every call carries the caller's token. Tests pass their own. */
export interface FeedSource {
  user(token: string): Promise<string | null>;
  memberships(token: string, userId: string): Promise<{ team_id: string; role: 'viewer' | 'contributor' | 'admin' }[]>;
  clientMemberships(token: string, userId: string): Promise<{ team_id: string; client_id: string }[]>;
  teamDocs(token: string, teamId: string, collection: 'events' | 'archive'): Promise<RawDoc[]>;
  clientEvents(token: string, teamId: string, clientId: string): Promise<KernelEvent[]>;
}

export function restFeedSource(sb: SupabaseRead): FeedSource {
  const get = async (token: string, path: string, what: string) => {
    const r = await fetch(`${sb.url}${path}`, { headers: { apikey: sb.publishableKey, authorization: `Bearer ${token}` } });
    if (!r.ok) throw new Error(`${what} ${r.status}`);
    return r.json();
  };
  const q = encodeURIComponent;
  return {
    async user(token) {
      const r = await fetch(`${sb.url}/auth/v1/user`, { headers: { apikey: sb.publishableKey, authorization: `Bearer ${token}` } });
      if (!r.ok) return null;
      return ((await r.json()) as { id?: string }).id ?? null;
    },
    memberships: (token, userId) => get(token, `/rest/v1/memberships?select=team_id,role&user_id=eq.${q(userId)}`, 'memberships'),
    clientMemberships: (token, userId) => get(token, `/rest/v1/client_members?select=team_id,client_id&user_id=eq.${q(userId)}`, 'client members'),
    teamDocs: (token, teamId, collection) => loadTeamDocs(sb, token, teamId, 1000, collection),
    clientEvents: (token, teamId, clientId) => loadClientEvents(sb, token, teamId, clientId),
  };
}

const D = 864e5;
const MODES: Mode[] = ['ocean', 'air', 'road', 'warehouse'];
const MAX_DAYS = 731;
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, OPTIONS', 'access-control-allow-headers': 'authorization, apikey, content-type', 'access-control-max-age': '86400' };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...CORS } });
const fail = (status: number, reason: string) => json(status, { ok: false, reason });

/** A day (2026-11-01, taken as UTC midnight) or a full ISO time; null when neither. */
export function parseTime(v: string | null): number | null {
  if (!v) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return Date.parse(`${v}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}T/.test(v)) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

export interface FeedQuery {
  team?: string;
  from: number;
  to: number;
  client?: string;
  mode?: Mode;
  scope: 'team' | 'client';
  table?: TableName;
  format: 'json' | 'csv';
}

/** The query, checked; a string says what is wrong with it. */
export function parseQuery(url: URL, now: number): FeedQuery | string {
  const p = url.searchParams;
  const to = p.has('to') ? parseTime(p.get('to')) : now;
  if (to == null) return 'to: give a day (2026-12-01) or an ISO time';
  const from = p.has('from') ? parseTime(p.get('from')) : to - 90 * D;
  if (from == null) return 'from: give a day (2026-11-01) or an ISO time';
  if (from >= to) return 'from must be before to';
  if (to - from > MAX_DAYS * D) return `the period can be at most ${MAX_DAYS} days`;
  const team = p.get('team') ?? undefined;
  if (team && !/^[0-9a-f-]{36}$/i.test(team)) return 'team: give the team id';
  const client = p.get('client') ?? undefined;
  if (client && !/^[A-Za-z0-9_.-]{1,60}$/.test(client)) return 'client: give a client id';
  const mode = p.get('mode') ?? undefined;
  if (mode && !MODES.includes(mode as Mode)) return `mode: one of ${MODES.join(', ')}`;
  const scope = p.get('scope') ?? 'team';
  if (scope !== 'team' && scope !== 'client') return 'scope: team or client';
  const table = p.get('table') ?? undefined;
  if (table && !TABLE_NAMES.includes(table as TableName)) return `table: one of ${TABLE_NAMES.join(', ')}`;
  const format = p.get('format') ?? 'json';
  if (format !== 'json' && format !== 'csv') return 'format: json or csv';
  if (format === 'csv' && !table) return 'format=csv needs a table';
  return { team, from, to, client, mode: mode as Mode | undefined, scope, table: table as TableName | undefined, format };
}

/** Never throws. */
export async function handleFeed(request: Request, rawEnv: FeedEnv, now = Date.now(), source?: FeedSource): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'GET') return fail(405, 'Read the feed with GET.');
  const url = (rawEnv.SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const key = (rawEnv.SUPABASE_PUBLISHABLE_KEY || rawEnv.SUPABASE_ANON_KEY || '').trim();
  if (!source && (!url || !key)) return fail(503, 'The feed is not configured.');
  try {
    const src = source ?? restFeedSource({ url, publishableKey: key });
    const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
    if (!token) return fail(401, 'Sign in: send your access token as "Authorization: Bearer …".');
    const userId = await src.user(token);
    if (!userId) return fail(401, 'Your sign-in has expired or is not valid.');
    const q = parseQuery(new URL(request.url), now);
    if (typeof q === 'string') return fail(400, q);

    const [teams, portals] = await Promise.all([src.memberships(token, userId), src.clientMemberships(token, userId)]);
    const ids = [...new Set([...teams.map((t) => t.team_id), ...portals.map((p) => p.team_id)])];
    const team = q.team ?? (ids.length === 1 ? ids[0] : undefined);
    if (!team) return fail(400, ids.length ? 'You belong to more than one team: name one with team=.' : 'You are not on any team.');
    const member = teams.find((t) => t.team_id === team);
    const portal = portals.find((p) => p.team_id === team);

    let scope: FeedScope;
    if (member && q.scope === 'team') scope = { kind: 'team', money: member.role === 'admin' };
    else if (member) {
      if (!q.client) return fail(400, 'scope=client needs client=, the client whose feed to show.');
      scope = { kind: 'client', clientId: q.client };
    } else if (portal) {
      if (q.client && q.client !== portal.client_id) return fail(403, 'You can read only your own organisation’s feed.');
      scope = { kind: 'client', clientId: portal.client_id };
    } else return fail(403, 'You are not on this team.');
    if (q.table && !tablesFor(scope).includes(q.table)) return fail(403, `The ${q.table} table is not part of this feed.`);

    const opts = { from: q.from, to: q.to, now, scope, client: scope.kind === 'team' ? q.client : undefined, mode: q.mode };
    let feed;
    if (scope.kind === 'team') {
      const [docs, archive] = await Promise.all([src.teamDocs(token, team, 'events'), src.teamDocs(token, team, 'archive')]);
      const old = archivedEvents(archive);
      feed = withLiveTeam(docs, now, (t) => buildFeed(teamBook(t.events, t.shipments, project(old, now), now), opts));
    } else {
      const events = await src.clientEvents(token, team, scope.clientId);
      // no team settings: a client's figures rest on the defaults; held so nothing else changes them meanwhile
      holdTeam(`feed:${team}:${scope.clientId}`, []);
      try {
        feed = buildFeed(clientBook(events, scope.clientId, now), opts);
      } finally {
        releaseTeam();
      }
    }

    if (!q.table) return json(200, { ok: true, ...feed });
    const t = feed.tables[q.table]!;
    if (q.format === 'json') return json(200, { ok: true, meta: feed.meta, table: t });
    const day = (v: number) => new Date(v).toISOString().slice(0, 10);
    return new Response(toCsv(t), {
      status: 200,
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="4pl-os-${q.table}-${day(q.from)}-to-${day(q.to)}.csv"`,
        'cache-control': 'no-store',
        ...CORS,
      },
    });
  } catch (e) {
    const reason = String((e as Error)?.message ?? e).replace(/(sb_[a-z]+_|eyJ)[A-Za-z0-9._-]+/g, '[key]').slice(0, 200);
    return fail(500, `Something went wrong: ${reason}`);
  }
}
