// A copy of the team's documents in this browser (#368), so the standalone app can show the screen at once
// from what it last saw and then bring it up to date in the background. Used by the Supabase provider only.
//
// The copy is never the source of truth: every load still asks the store which documents exist and when each
// last changed (`listCollection` in supabase.ts), fetches the ones that are new or changed, and drops the ones
// that are gone. Row-level security still decides what comes back; a person who loses access sees the copy
// emptied on the next load. The copy is kept per signed-in person and team, and deleted on sign-out.

import * as clock from '../clock';
export interface CachedDoc {
  id: string;
  data: Record<string, unknown>;
  /** The store's `updated_at` for this document, as `stamp()` writes it. */
  at: string;
}

export interface DocCache {
  /** Every cached document of one collection, or null when this collection was never saved in full. */
  read(collection: string): Promise<CachedDoc[] | null>;
  /** Save changes. `all` replaces the whole collection (after a full sync); otherwise `put` and `del` are applied. */
  write(collection: string, change: { put?: CachedDoc[]; del?: string[]; all?: CachedDoc[] }): Promise<void>;
}

/** One time format for `updated_at`, whichever way it arrived (PostgREST writes `2026-12-19T12:57:55.083694+00:00`,
 * realtime may write `2026-12-19 12:57:55.083694+00`): whole seconds since 1970, a dot, then microseconds. */
export function stamp(s: unknown): string {
  if (typeof s !== 'string') return '';
  const m = /^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d:\d\d)(?:\.(\d+))?(Z|[+-]\d\d(?::?\d\d)?)?$/.exec(s.trim());
  if (!m) return s;
  let tz = m[4] ?? 'Z';
  if (/^[+-]\d\d$/.test(tz)) tz += ':00';
  else if (/^[+-]\d{4}$/.test(tz)) tz = `${tz.slice(0, 3)}:${tz.slice(3)}`;
  const ms = Date.parse(`${m[1]}T${m[2]}${tz}`);
  if (Number.isNaN(ms)) return s;
  return `${ms / 1000}.${(m[3] ?? '').padEnd(6, '0').slice(0, 6)}`;
}

/** A cache in memory, for tests. */
export function memoryCache(): DocCache & { cols: Map<string, Map<string, CachedDoc>> } {
  const cols = new Map<string, Map<string, CachedDoc>>();
  return {
    cols,
    async read(collection) {
      const c = cols.get(collection);
      return c ? [...c.values()].map((d) => ({ ...d })) : null;
    },
    async write(collection, { put = [], del = [], all }) {
      let c = cols.get(collection);
      if (all) cols.set(collection, (c = new Map(all.map((d) => [d.id, { ...d }]))));
      if (!c) return; // never saved in full: a partial change would read as the whole collection later
      for (const d of put) c.set(d.id, { ...d });
      for (const id of del) c.delete(id);
    },
  };
}

const DB = 'fourpl-store-cache-v1';
const DOCS = 'docs';
const META = 'meta';

let opening: Promise<IDBDatabase> | null = null;
function openDb(): Promise<IDBDatabase> {
  if (opening) return opening;
  opening = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DOCS)) db.createObjectStore(DOCS, { keyPath: ['scope', 'collection', 'id'] });
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META, { keyPath: ['scope', 'collection'] });
    };
    req.onsuccess = () => {
      const db = req.result;
      // another tab deleting the cache (sign-out) must not wait on this connection
      db.onversionchange = () => {
        db.close();
        opening = null;
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('cache blocked'));
  });
  opening.catch(() => (opening = null));
  return opening;
}

const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('aborted'));
  });

/** The browser's IndexedDB, scoped to one person and team; null where IndexedDB is not available. Any failure
 * (storage full, private mode) reads as "nothing cached" and writes are dropped: the app then loads as before. */
export function idbCache(scope: string): DocCache | null {
  if (typeof indexedDB === 'undefined' || !scope) return null;
  const range = (collection: string) => IDBKeyRange.bound([scope, collection], [scope, collection, []]);
  return {
    async read(collection) {
      try {
        const db = await openDb();
        const tx = db.transaction([DOCS, META], 'readonly');
        const ask = <T,>(r: IDBRequest<T>) =>
          new Promise<T>((res, rej) => {
            r.onsuccess = () => res(r.result);
            r.onerror = () => rej(r.error);
          });
        // both requests go in at once, while the transaction is open
        const [meta, rows] = await Promise.all([
          ask(tx.objectStore(META).get([scope, collection])),
          ask(tx.objectStore(DOCS).getAll(range(collection)) as IDBRequest<{ id: string; data: Record<string, unknown>; at: string }[]>),
        ]);
        if (!meta) return null;
        return rows.map((r) => ({ id: r.id, data: r.data, at: r.at }));
      } catch {
        return null;
      }
    },
    async write(collection, { put = [], del = [], all }) {
      try {
        const db = await openDb();
        const tx = db.transaction([DOCS, META], 'readwrite');
        const docs = tx.objectStore(DOCS);
        const meta = tx.objectStore(META);
        if (all) {
          docs.delete(range(collection));
          for (const d of all) docs.put({ scope, collection, id: d.id, data: d.data, at: d.at });
          meta.put({ scope, collection, savedAt: clock.now() });
        } else {
          // a partial change to a collection that was never saved in full is dropped (the meta row marks it saved);
          // the writes go in from the count's own callback so the transaction is certain to be still open
          const r = meta.count([scope, collection]);
          r.onsuccess = () => {
            if (!r.result) return;
            for (const d of put) docs.put({ scope, collection, id: d.id, data: d.data, at: d.at });
            for (const id of del) docs.delete([scope, collection, id]);
          };
        }
        await done(tx);
      } catch {
        // storage full or unavailable: forget this scope's copy so a half-written one is never read
        await forget(scope).catch(() => {});
      }
    },
  };
}

async function forget(scope: string) {
  const db = await openDb();
  const tx = db.transaction([DOCS, META], 'readwrite');
  tx.objectStore(DOCS).delete(IDBKeyRange.bound([scope], [scope, []]));
  tx.objectStore(META).delete(IDBKeyRange.bound([scope], [scope, []]));
  await done(tx);
}

/** Delete every cached copy in this browser (sign-out). */
export function clearDocCache(): Promise<void> {
  if (typeof indexedDB === 'undefined') return Promise.resolve();
  return new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(DB);
    // resolve either way: sign-out must never wait on the cache
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
    setTimeout(resolve, 1500);
  });
}
