// Per-projection event-type versions (#675 slice 3).
//
// The log is append-only and event ids are deterministic, so a projection that reads only some event
// types cannot change when an event of another type arrives. Each projection in kernel.tsx declares the
// types it reads; `eventVersions` fingerprints every type present (count plus a hash of id + recordedAt,
// so a removal or a same-count replacement also moves the version), and `typesKey` turns the declared
// types into the memo key. A writing click then re-runs only the projections whose types it touched,
// instead of all ~36 full-log scans. Declaring too few types would serve stale state, so the lists in
// kernel.tsx sit beside the call and the test pins the fingerprint behaviour.
import type { KernelEvent } from './types';

export interface TypeVersion {
  n: number;
  hash: number;
}

// Integer mixing only, no string building: this scan runs on every append, so it has to stay far
// cheaper than the projections it skips. Ids are deterministic and the log is append-only; count plus
// a mix of recordedAt and id shape moves on any append, removal or realistic replacement.
const mix = (h: number, n: number) => Math.imul(h ^ (n | 0), 0x01000193) >>> 0;

/** One fingerprint per event type in the log. O(events) with a tiny constant: the scan this replaces
 *  ran a full projection per type list, each allocating its own state. */
export function eventVersions(events: KernelEvent[]): Map<string, TypeVersion> {
  const out = new Map<string, TypeVersion>();
  for (const e of events) {
    let v = out.get(e.type);
    if (!v) out.set(e.type, (v = { n: 0, hash: 0x811c9dc5 }));
    v.n++;
    v.hash = mix(v.hash, e.recordedAt);
    v.hash = mix(v.hash, e.id.length * 131 + (e.id.charCodeAt(0) || 0) * 17 + (e.id.charCodeAt(e.id.length - 1) || 0));
  }
  return out;
}

/** Memo key for a projection reading `types`. A trailing `*` matches a family prefix (`BOARD_*`),
 *  for projections that dispatch on a prefix. */
export function typesKey(versions: Map<string, TypeVersion>, types: readonly string[]): string {
  let key = '';
  for (const t of types) {
    if (t.endsWith('*')) {
      const prefix = t.slice(0, -1);
      let n = 0;
      let hash = 0x811c9dc5;
      for (const [type, v] of versions)
        if (type.startsWith(prefix)) {
          n += v.n;
          hash = mix(mix(hash, v.n), v.hash);
        }
      key += `${t}=${n}:${hash};`;
    } else {
      const v = versions.get(t);
      key += `${t}=${v ? `${v.n}:${v.hash}` : '0'};`;
    }
  }
  return key;
}

const ids = new WeakMap<object, number>();
let nextId = 1;
/** A stable token for a non-event dependency (a Map, an array, a settings object): the same object
 *  keeps its token, a new object gets a new one, primitives pass through. Lets a versioned projection
 *  also depend on `shipments` or `clientContracts` by identity, exactly as useMemo would. */
export function identityKey(...values: unknown[]): string {
  return values
    .map((v) => {
      if (v === null || typeof v !== 'object') return String(v);
      let id = ids.get(v);
      if (!id) ids.set(v, (id = nextId++));
      return `#${id}`;
    })
    .join('|');
}

/** The previous map, when the next one holds the very same values: downstream memos keyed on the map's
 *  identity then hold too. This is what makes an unrelated append free — the projector reuses unchanged
 *  shipment objects (snapshot.ts), so the shipments map itself can keep its identity. */
export function stableMap<K, V>(prev: Map<K, V> | null, next: Map<K, V>): Map<K, V> {
  if (!prev || prev.size !== next.size) return next;
  for (const [k, v] of next) if (prev.get(k) !== v) return next;
  return prev;
}
