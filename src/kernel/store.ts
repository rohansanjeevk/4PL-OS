// Store adapter: one interface over the shared artifact database, with an
// in-browser fallback so the OS still runs where the shared store isn't available.
import type { ChannelKind, ChannelStatus, MyAlert, NotifyPrefs } from './alertsettings';
import type { FeedKey, NewFeedKey } from './feedkeys';

export interface RawDoc {
  id: string;
  data: Record<string, unknown>;
}

/** What the screen says when a subscription fails. `retrying` is set by a backend that will load again by itself
 * (the Supabase provider, #274); the note clears once a load comes back. */
export function loadErrorNote(e: { code: string; retrying?: boolean }): string {
  if (e.code === 'revoked') return 'Connection to the shared store was lost.';
  if (e.retrying) return `The shared store did not answer (${e.code}). Trying again.`;
  return `The shared store refused the subscription (${e.code}).`;
}

export interface Backend {
  mode: 'shared' | 'local';
  /** Optional: the store itself refuses a live step taken alone past the limit all agents share, and a setting of it by anyone
   *  but an admin (the team database, #1464). Without it the live workspace has no shared limit, so nothing there spends alone. */
  guardsSharedLimit?: boolean;
  /** Optional: the kind of team (#494), from the team's row; absent means a 4PL team. */
  teamKind?: import('./teamkind').TeamKind;
  /** Optional: this browser's store only: told when what is on screen no longer fits in it, and when it does again (#1623). */
  onFull?: (cb: (full: boolean) => void) => void;
  /** Optional: resolves when the team's store answered after this browser's copy had been opened, for somebody who may write to it. */
  late?: Promise<void>;
  /** Present on a branch (#1380): a private copy that reads the original as it stood and writes only to itself. */
  branch?: import('./providers/branch').BranchInfo;
  subscribe(
    collection: string,
    onDocs: (docs: RawDoc[], meta: { fromCache: boolean }) => void,
    /** `retrying`: the backend will load again by itself, so the error may clear without a reload. */
    onErr: (e: { code: string; message: string; retrying?: boolean }) => void,
    /** Optional: how far a first load has got, in documents (the Supabase provider, when nothing is cached, #368). */
    onProgress?: (fetched: number, total: number) => void,
  ): () => void;
  set(path: string, data: Record<string, unknown>): Promise<void>;
  del(path: string): Promise<void>;
  /** Optional: who is signed in and what they may do, for backends that sign people in themselves
   * (the Supabase provider). Without it the kernel asks window.claude, or assumes a single local user. */
  identity?: () => Promise<{ id: string; name?: string; canWrite: boolean; isAdmin: boolean } | null>;
  /** Optional: the team's members, for @mentions in notes (#379), for backends that sign people in (the Supabase
   * provider reads `memberships`, which every member may read). Without it the kernel offers the people seen in the log. */
  members?: () => Promise<{ id: string; name: string; role: 'viewer' | 'contributor' | 'admin' }[]>;
  /** Optional: sign out, for backends that sign people in. */
  signOut?: () => Promise<void>;
  /** Optional: delivery links for drivers and their proof (#152), for the Supabase provider only. `link` makes a
   * link for a live shipment's delivery leg, or with `stage` 'pickup' its pickup leg (#827), and returns its token once;
   * `fileUrl` gives a short-lived address for a photo or signature in the private "pod" bucket. */
  pod?: {
    link: (shipmentId: string, legSeq: number, hours: number, stage?: 'pickup' | 'delivery') => Promise<string>;
    fileUrl: (path: string) => Promise<string>;
  };
  /** Optional: alert settings (#160), for the Supabase provider only: the team's Slack or Teams channel (admins set
   * or remove it; its address is never read back) and the signed-in person's own alert settings and alerts. */
  alerts?: {
    channels: () => Promise<ChannelStatus[]>;
    setChannel: (kind: ChannelKind, url: string | null) => Promise<void>;
    myPrefs: () => Promise<NotifyPrefs | null>;
    savePrefs: (p: NotifyPrefs) => Promise<void>;
    myAlerts: (limit: number) => Promise<MyAlert[]>;
  };
  /** Optional: feed keys for a scheduled refresh of the analytics feed (#191, server side #173), for the Supabase
   * provider only and admins only (the database refuses anyone else). `create` returns the key once; it is never
   * stored or read back. `feedUrl` is the address to paste into Power BI, or null when the project URL is unknown. */
  feedKeys?: {
    list: () => Promise<FeedKey[]>;
    create: (k: NewFeedKey) => Promise<string>;
    revoke: (id: string) => Promise<void>;
    feedUrl: (client?: string | null) => string | null;
  };
  /** Optional: carrier tender links (#381), for the Supabase provider only (contributors and admins make them; the
   * database refuses anyone else). `create` returns the token once; `list` gives each link's state, never its token. */
  tenderLinks?: {
    create: (tenderId: string, view: import('./tenderlink').CarrierView) => Promise<string>;
    list: (tenderIds: string[]) => Promise<import('./tenderlink').TenderLinkRow[]>;
    url: (token: string) => string;
  };
  /** Optional: cargo sensor keys and device links (#239), for the Supabase provider only. Keys: admins only, the key
   * returned once by `createKey`. Devices: contributors and admins link a device to a live shipment (linking again moves it). */
  sensors?: {
    listKeys: () => Promise<import('./sensorlinks').SensorKey[]>;
    createKey: (name: string) => Promise<string>;
    revokeKey: (id: string) => Promise<void>;
    devices: (shipmentId?: string) => Promise<import('./sensorlinks').LinkedDevice[]>;
    link: (device: string, shipmentId: string) => Promise<void>;
    unlink: (device: string) => Promise<void>;
    ingestUrl: () => string | null;
  };
  /** Optional: the pooled data store (#546), for the Supabase provider only. The store reads consent from the team's
   * own log and checks every row again; pooled figures come out only above the group sizes in `kernel/pool.ts`. */
  pool?: import('./pool').PoolApi;
  /** Optional: rate request links (#406), for the Supabase provider only (contributors and admins make them).
   * `create` returns the token once; `list` gives each link's state, never its token. */
  rateLinks?: {
    create: (requestId: string, partyId: string, view: import('./raterequest').TransporterView) => Promise<string>;
    list: (requestId: string) => Promise<import('./raterequest').RateLinkRow[]>;
    url: (token: string) => string;
  };
  /** Optional: supplier update links (#497), for the Supabase provider only (contributors and admins make and revoke
   * them). `create` returns the token once; `list` gives each link's state, never its token. */
  supplierLinks?: {
    create: (poId: string, days?: number) => Promise<string>;
    revoke: (poId: string) => Promise<void>;
    list: (poId?: string) => Promise<import('./inbound').SupplierLinkRow[]>;
    url: (token: string) => string;
  };
  /** Optional: supplier commitment links (#760), for the Supabase provider only: a contributor makes a link for one
   *  supplier and one planning cycle; the supplier confirms or proposes each quantity asked on supplier-plan.html,
   *  which writes SUPPLY_COMMITMENT_SET with via 'portal'. The artifact has none, and the team records replies itself. */
  supplyCommitLinks?: {
    create: (o: { supplier: string; cycle: string; grain: import('./demand').Grain; asks: import('./supplyplan').PortalAsk[]; days?: number }) => Promise<string>;
    revoke: (o: { supplier: string; cycle: string; grain: import('./demand').Grain }) => Promise<void>;
    list: () => Promise<import('./supplyplan').SupplyCommitLinkRow[]>;
    url: (token: string) => string;
  };
  /** Optional: the marketplace gate (#504), for the Supabase provider only: whether a company may open requests to
   * other providers. The answer never says which team manages it; a block is written to both logs by the database. */
  marketGate?: (gstinOrPan: string, company: string) => Promise<{ open: boolean; reason?: 'managed' }>;
  /** Optional: the marketplace (#503), for the Supabase provider only. Requests, listings and quotes live in shared
   * tables under row-level security; each team's own steps are also written to its own log by the database. */
  marketplace?: {
    listings: () => Promise<(import('./marketplace').Listing & { mine: boolean })[]>;
    setListing: (l: import('./marketplace').Listing) => Promise<void>;
    post: (r: import('./marketplace').MarketRequest, tax: string, company: string) => Promise<void>;
    close: (requestId: string) => Promise<void>;
    /** requests this team may quote on: open, from other teams, fitting its listing */
    forUs: () => Promise<(import('./marketplace').MarketRequest & { at: number })[]>;
    /** this team's quotes, by request */
    ourQuotes: () => Promise<import('./marketplace').MarketQuote[]>;
    quote: (requestId: string, lines: import('./marketplace').QuoteLine[], note: string, validDays: number) => Promise<void>;
  };
  /** Optional: consignee tracking links (#382), for the Supabase provider only (contributors and admins, or the
   * shipment's own client in the portal). `create` returns the token once; `list` never gives a token back. */
  trackingLinks?: {
    create: (shipmentId: string, opts: { expiresAt?: number; bands?: import('./tracklink').LinkBands }) => Promise<string>;
    list: (shipmentId: string) => Promise<import('./tracklink').TrackingLinkRow[]>;
    revoke: (id: string) => Promise<void>;
    url: (token: string) => string;
  };
  /** Optional: the team's people (#377), for the Supabase provider only and admins only (the database refuses
   * anyone else). `invite` adds someone with an account at once, or has the "team" Edge Function send Supabase
   * Auth's invitation email; the service-role key never reaches the page. */
  team?: {
    people: () => Promise<import('./team').TeamPeople>;
    invite: (x: import('./team').InviteInput) => Promise<import('./team').InviteResult>;
    setRole: (userId: string, role: 'viewer' | 'contributor' | 'admin') => Promise<void>;
    remove: (userId: string) => Promise<void>;
    cancelInvite: (email: string) => Promise<void>;
  };
  /** Optional: webhooks to clients' systems (#383), for the Supabase provider only and admins only. `create`
   * returns the signing secret once; nothing reads it back. The worker sends. */
  webhooks?: {
    list: () => Promise<import('./webhooks').WebhookRow[]>;
    create: (clientId: string, url: string, kinds: import('./webhooks').HookKind[]) => Promise<{ id: string; secret: string }>;
    update: (id: string, change: { kinds?: import('./webhooks').HookKind[]; resume?: boolean }) => Promise<void>;
    remove: (id: string) => Promise<void>;
    attempts: (limit?: number) => Promise<import('./webhooks').HookAttempt[]>;
  };
}

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    claude?: { use: (name: string) => Promise<any> };
  }
}

// ---------- Shared backend ----------
function sharedBackend(db: any): Backend {
  return {
    mode: 'shared',
    subscribe(collection, onDocs, onErr) {
      return db.collection(collection).onSnapshot(
        (snap: any) =>
          onDocs(
            snap.docs.map((d: any) => ({ id: d.id, data: d.data() as Record<string, unknown> })),
            { fromCache: !!snap.metadata?.fromCache },
          ),
        (e: any) => onErr({ code: e?.code ?? 'unavailable', message: e?.message ?? String(e) }),
      );
    },
    set: (path, data) => db.doc(path).set(data),
    del: (path) => db.doc(path).delete(),
  };
}

// ---------- Local backend (single browser, persisted when storage allows) ----------
const LS_KEY = 'fourpl-os-local-v1';
function localBackend(): Backend {
  const docs = new Map<string, Record<string, unknown>>();
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) for (const [k, v] of Object.entries(JSON.parse(raw))) docs.set(k, v as Record<string, unknown>);
  } catch {
    /* storage unavailable */
  }
  const subs = new Set<{ col: string; cb: (d: RawDoc[], m: { fromCache: boolean }) => void }>();
  let full = false;
  let onFull: ((full: boolean) => void) | undefined;
  const setFull = (v: boolean) => {
    if (v !== full) onFull?.((full = v));
  };
  let persistTimer: number | undefined;
  let persistSince = 0;
  const flush = () => {
    if (persistTimer === undefined) return;
    window.clearTimeout(persistTimer);
    persistTimer = undefined;
    persistSince = 0;
    window.removeEventListener('pagehide', flush);
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(Object.fromEntries(docs)));
      setFull(false);
    } catch {
      setFull(true); // no room, or storage switched off: what was saved before stays, and the screen says so
    }
  };
  const persist = () => {
    // A reload can discard the timer. Only a page with pending edits should save on exit.
    // Writes keep coming while agents work, so the wait is capped: a burst
    // must not push the save back for ever (#1543).
    if (persistTimer === undefined) {
      window.addEventListener('pagehide', flush);
      persistSince = performance.now();
    } else window.clearTimeout(persistTimer);
    persistTimer = window.setTimeout(flush, Math.max(0, Math.min(300, persistSince + 1000 - performance.now())));
  };
  const emit = (col: string) => {
    const list: RawDoc[] = [];
    for (const [path, data] of docs) {
      const i = path.lastIndexOf('/');
      if (path.slice(0, i) === col) list.push({ id: path.slice(i + 1), data });
    }
    list.sort((a, b) => (a.id < b.id ? -1 : 1));
    for (const s of subs) if (s.col === col) s.cb(list, { fromCache: false });
  };
  const colOf = (path: string) => path.slice(0, path.lastIndexOf('/'));
  // Like the shared store, tell listeners after the write has returned, once per burst.
  // Telling them inside every write made a hundred writes in one click re-render a hundred times in a row.
  const dirty = new Set<string>();
  let emitTimer = 0;
  const emitSoon = (col: string) => {
    dirty.add(col);
    if (emitTimer) return;
    emitTimer = window.setTimeout(() => {
      emitTimer = 0;
      const cols = [...dirty];
      dirty.clear();
      cols.forEach(emit);
    }, 0);
  };
  return {
    mode: 'local',
    onFull(cb) {
      onFull = cb;
      if (full) cb(true);
    },
    subscribe(col, cb) {
      const s = { col, cb };
      subs.add(s);
      queueMicrotask(() => emit(col));
      return () => subs.delete(s);
    },
    async set(path, data) {
      docs.set(path, JSON.parse(JSON.stringify(data)));
      persist();
      emitSoon(colOf(path));
    },
    async del(path) {
      docs.delete(path);
      persist();
      emitSoon(colOf(path));
    },
  };
}

// ---------- Whose store ----------
// In the artifact the team's store is only for people who may write to it (#1623). Anybody else works in a copy of their own
// in this browser and never reads the team's. The platform says who may write in one of three ways:
//   yes or no       `can('data.write')`
//   nothing (null)  a visitor from outside the team, above all: then an editor or the owner may, and anybody else is asked of
//                   the store itself, by deleting a document that never existed. That reads nothing and changes nothing. It
//                   goes through for whoever may write, and is refused to anybody else (seen as `not-found` on the real
//                   store, documented as `invalid_argument`), so any refusal that will not pass by itself is a no. A read is never refused: somebody shut
//                   out sees an empty store, which would look like lost work or a dead app
// What cannot be settled is treated as before: the team's store.
const TEAM_KEY = 'fourpl.sharedOpened'; // this browser has opened the team's store before
const teamHere = () => {
  try {
    // the first published version kept it under a name the standalone sign-in uses for the chosen team
    return localStorage.getItem(TEAM_KEY) === '1' || localStorage.getItem('fourpl.team') === '1';
  } catch {
    return false;
  }
};
const within = <T>(p: Promise<T>, ms: number): Promise<T | null> => Promise.race([p.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), ms))]);

/** Failures that say nothing about the person: they pass, or the connection went. An error with no code is one of them. */
const PASSING = new Set(['unavailable', 'resource_exhausted', 'cancelled', 'aborted', 'deadline_exceeded', 'timeout', 'revoked']);
const passing = (e: any) => typeof e?.code !== 'string' || PASSING.has(e.code.toLowerCase().replace(/-/g, '_'));

async function mayWrite(user: Promise<any>, db: Promise<any>, ms: number): Promise<boolean | null> {
  const u = await user;
  const said = await u?.can?.('data.write');
  if (typeof said === 'boolean') return said;
  if ((await u?.canEdit?.()) || (await u?.isOwner?.())) return true;
  const d = await db;
  if (!d) return null;
  return within(
    d.doc('events/_may-this-person-write').delete().then(
      () => true,
      (e: any) => (passing(e) ? null : false),
    ),
    ms,
  );
}

let choose: (() => void) | undefined;
/** The person asked for their own copy instead of waiting for the team's store. */
export const openOwnCopy = () => choose?.();
/** Whether this browser has opened the team's store before: it is then never replaced by an empty copy without asking. */
export const knowsTeam = teamHere;

export async function connect(timeoutMs = 15000): Promise<Backend> {
  const use = window.claude?.use;
  if (!use) return localBackend();
  const chosen = new Promise<'own'>((r) => (choose = () => r('own')));
  const db = use('db').catch(() => null);
  const write = mayWrite(use('user').catch(() => null), db, 8000).catch(() => null);
  // a plain no needs no store at all, so that visitor does not wait for one
  const no = write.then((w) => (w === false ? ('own' as const) : new Promise<never>(() => {})));
  const answered = db.then((d) => (d || !teamHere() ? { d } : new Promise<never>(() => {})));
  const first = await Promise.race([
    no,
    chosen,
    answered,
    ...(teamHere() ? [] : [new Promise<{ d: null }>((r) => setTimeout(() => r({ d: null }), timeoutMs))]),
  ]);
  if (first !== 'own' && first.d) {
    const w = await Promise.race([within(write, 10000), chosen]);
    if (w !== false && w !== 'own') {
      try {
        if (w) localStorage.setItem(TEAM_KEY, '1');
      } catch {
        /* storage unavailable */
      }
      return sharedBackend(first.d);
    }
  }
  return { ...localBackend(), late: db.then(async (d) => (d && (await write) === true ? undefined : new Promise<never>(() => {}))) };
}

// ---------- Write queue: limited concurrency, retry on transient/budget errors ----------
export class WriteQueue {
  private q: { path: string; data?: Record<string, unknown>; del?: boolean; resolve: () => void; reject: (e: unknown) => void }[] = [];
  private active = 0;
  private inflight = new Set<string>();
  onProgress?: (pending: number) => void;
  onFatal?: (e: { code: string; message: string }) => void;
  private backend: Backend;
  private concurrency: number;
  constructor(backend: Backend, concurrency = 3) {
    this.backend = backend;
    this.concurrency = concurrency;
  }

  get pending() {
    return this.q.length + this.active;
  }

  put(path: string, data: Record<string, unknown>) {
    return new Promise<void>((resolve, reject) => {
      this.q.push({ path, data, resolve, reject });
      this.pump();
    });
  }
  remove(path: string) {
    return new Promise<void>((resolve, reject) => {
      this.q.push({ path, del: true, resolve, reject });
      this.pump();
    });
  }

  private pump() {
    this.onProgress?.(this.pending);
    while (this.active < this.concurrency) {
      // one write at a time per document
      const idx = this.q.findIndex((j) => !this.inflight.has(j.path));
      if (idx < 0) return;
      const job = this.q.splice(idx, 1)[0];
      this.active++;
      this.inflight.add(job.path);
      this.run(job).finally(() => {
        this.active--;
        this.inflight.delete(job.path);
        this.pump();
      });
    }
  }

  private async run(job: (typeof this.q)[number]) {
    let delay = 600;
    const maxAttempts = 6;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        if (job.del) await this.backend.del(job.path);
        else await this.backend.set(job.path, job.data!);
        job.resolve();
        return;
      } catch (e: any) {
        const code = e?.code ?? 'unavailable';
        if (code === 'unavailable' || code === 'resource_exhausted') {
          if (attempt === maxAttempts) break;
          await new Promise((r) => setTimeout(r, delay + Math.random() * delay));
          delay *= 2;
          continue;
        }
        this.onFatal?.({ code, message: e?.message ?? String(e) });
        job.reject(e);
        return;
      }
    }
    const err = { code: 'unavailable', message: 'The shared store did not accept the write after several tries.' };
    this.onFatal?.(err);
    job.reject(err);
  }
}
