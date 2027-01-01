// Feed keys (#191, the screen for #173): the long-lived keys Power BI uses to refresh the analytics feed with no
// one signed in. The keys are made, listed and revoked through the Supabase seam (`Backend.feedKeys`, store.ts),
// which calls the database functions in supabase/migrations/20261218040000_feed_keys.sql. A key comes back once,
// from `create`; only its SHA-256 is stored, so it can never be shown again. Admins only, standalone only: the
// Claude artifact has no Supabase and offers no feed keys.

export type FeedKeyScope = 'team' | 'team_money' | 'client';
export const FEED_KEY_SCOPES: FeedKeyScope[] = ['team', 'team_money', 'client'];

export const SCOPE_LABEL: Record<FeedKeyScope, string> = {
  team: 'Team, without money',
  team_money: 'Team, with money',
  client: 'One client',
};

/** What each scope reads, said plainly beside the choice. */
export const SCOPE_TEXT: Record<FeedKeyScope, string> = {
  team: 'The team’s feed as a viewer gets it: every table without costs, revenue or margin.',
  team_money: 'The team’s feed as an admin gets it: every table, costs, revenue and margin included.',
  client: 'One client’s feed from the client-safe copy of the log: no money and no exceptions, and no other client.',
};

/** The warning the issue asks for: a team key of either kind can read the raw log, money in the events included. */
export const TEAM_KEY_WARNING =
  'A team key of either kind reads the team’s log as a viewer could, money in the raw events included, even though the “without money” feed leaves money out. Give one only to someone you would add as a viewer. Anyone outside the team gets a client key.';

export const SHOWN_ONCE = 'This key is shown once. Store it in Power BI now.';

/** One key as `feed_keys_list` returns it: never the key or its hash. Times are epoch milliseconds. */
export interface FeedKey {
  id: string;
  name: string;
  scope: FeedKeyScope;
  clientId: string | null;
  createdAt: number;
  expiresAt: number;
  lastUsedAt: number | null;
  revokedAt: number | null;
}

export interface NewFeedKey {
  name: string;
  scope: FeedKeyScope;
  /** the client id for a client key; null for a team key */
  client: string | null;
  /** how long the key lasts, 1 to 730 days */
  days: number;
}

export const DEFAULT_DAYS = 365;
export const MAX_DAYS = 730;
export const DAY_CHOICES = [30, 90, 180, 365, 730];

/** The same shape create_feed_key returns and feed_key_row accepts. */
export const KEY_RE = /^fk_[A-Za-z0-9_-]{43}$/;
/** The same rule as feed_keys.client_id. */
export const CLIENT_ID_RE = /^[A-Za-z0-9_.-]{1,60}$/;

/** Why a new key would be refused: the same checks as the table and create_feed_key, so a wrong form is caught
 * before it is sent. The database checks them again. */
export function newKeyErrors(k: NewFeedKey): string[] {
  const errs: string[] = [];
  const name = k.name.trim();
  if (!name) errs.push('Give the key a name, such as the report or the person it is for.');
  else if (name.length > 80) errs.push('A key’s name is at most 80 characters.');
  if (!FEED_KEY_SCOPES.includes(k.scope)) errs.push('Choose what the key reads.');
  if (k.scope === 'client') {
    if (!k.client) errs.push('Choose the client this key reads.');
    else if (!CLIENT_ID_RE.test(k.client)) errs.push('That client id is not one the feed knows.');
  } else if (k.client) errs.push('A team key names no client.');
  if (!Number.isInteger(k.days) || k.days < 1 || k.days > MAX_DAYS) errs.push(`A key lasts between 1 and ${MAX_DAYS} days.`);
  return errs;
}

export type KeyState = 'live' | 'expired' | 'revoked';

export function keyState(k: Pick<FeedKey, 'expiresAt' | 'revokedAt'>, now: number): KeyState {
  if (k.revokedAt !== null) return 'revoked';
  return k.expiresAt <= now ? 'expired' : 'live';
}

export const STATE_LABEL: Record<KeyState, string> = { live: 'Working', expired: 'Expired', revoked: 'Revoked' };

/** Whole days until a live key stops working (0 when it expires today), or null once it no longer works. */
export function daysLeft(k: Pick<FeedKey, 'expiresAt' | 'revokedAt'>, now: number): number | null {
  if (keyState(k, now) !== 'live') return null;
  return Math.floor((k.expiresAt - now) / 86_400_000);
}

/** The queues the feed key list filters by (#1966): the same state, days-left and last-used facts each row
 * states. Expiring soon is a working key with at most 30 days left (the row’s amber warning); never used is a
 * working key Power BI has not read with yet, so an expired or revoked key is in neither queue. */
export type FeedKeyQueue = 'working' | 'expiring' | 'never' | 'expired' | 'revoked' | 'all';
export function filterFeedKeys(keys: FeedKey[], queue: FeedKeyQueue, now: number): FeedKey[] {
  if (queue === 'all') return keys;
  if (queue === 'working') return keys.filter((k) => keyState(k, now) === 'live');
  if (queue === 'expired') return keys.filter((k) => keyState(k, now) === 'expired');
  if (queue === 'revoked') return keys.filter((k) => keyState(k, now) === 'revoked');
  if (queue === 'expiring') return keys.filter((k) => { const left = daysLeft(k, now); return left !== null && left <= 30; });
  return keys.filter((k) => keyState(k, now) === 'live' && k.lastUsedAt === null);
}

/** The address to paste into Power BI (README "Analytics feed for BI tools"); a client key adds its scope and client. */
export function feedUrl(base: string, team: string, client?: string | null): string {
  const root = base.replace(/\/+$/, '');
  const q = new URLSearchParams({ team });
  if (client) {
    q.set('scope', 'client');
    q.set('client', client);
  }
  return `${root}/functions/v1/feed?${q.toString()}`;
}

/** A row from feed_keys_list, read defensively: anything malformed is left out. */
export function fromRow(r: Record<string, unknown>): FeedKey | null {
  const t = (v: unknown) => (typeof v === 'string' && v ? Date.parse(v) : NaN);
  const scope = r.scope as FeedKeyScope;
  if (typeof r.id !== 'string' || typeof r.name !== 'string' || !FEED_KEY_SCOPES.includes(scope)) return null;
  const createdAt = t(r.created_at);
  const expiresAt = t(r.expires_at);
  if (Number.isNaN(createdAt) || Number.isNaN(expiresAt)) return null;
  const opt = (v: unknown) => {
    const x = t(v);
    return Number.isNaN(x) ? null : x;
  };
  return {
    id: r.id,
    name: r.name,
    scope,
    clientId: typeof r.client_id === 'string' ? r.client_id : null,
    createdAt,
    expiresAt,
    lastUsedAt: opt(r.last_used_at),
    revokedAt: opt(r.revoked_at),
  };
}
