// A branch (#1380): a private copy of the operation to try things in. It is a `Backend` (kernel/store.ts), so every
// screen and command works on it unchanged. It reads the workspace it left from as that workspace stood when the
// branch was made (events recorded by then), and keeps every new write in its own layer in this browser. Nothing is
// written back: bringing a decision back is a fresh proposal in the original workspace, checked again (#1381).
//
// Nothing leaves a branch. The parts of the `Backend` that reach the outside (delivery links, alerts, feed keys, tender,
// rate and supplier links, sensors, the pooled store, the marketplace, tracking links, the team, webhooks) are absent,
// so their buttons say why; `kernel/ai.ts` gives no model and no connectors inside one (`inBranch`).
import type { Backend, RawDoc } from '../store';
import type { KernelEvent, StoredDoc } from '../types';
import type { Workspace } from '../work';
import { inWorkspace } from '../work';

export interface BranchInfo {
  id: string;
  name: string;
  /** who made it */
  maker: string;
  /** the moment it left from: it holds what had been recorded by then */
  leftAt: number;
  /** the workspace it left from */
  from: Workspace;
  /** shown on every screen while you are in it */
  colour: string;
  createdAt: number;
}

/** The capabilities a branch never has: every one of them reaches outside the browser. */
export const OUTWARD = ['pod', 'alerts', 'feedKeys', 'tenderLinks', 'sensors', 'pool', 'rateLinks', 'supplierLinks', 'supplyCommitLinks', 'marketGate', 'marketplace', 'trackingLinks', 'team', 'webhooks'] as const satisfies readonly (keyof Backend)[];

/** Where a branch keeps its own writes. */
export interface Layer {
  get(): Map<string, Record<string, unknown> | null>;
  save(docs: Map<string, Record<string, unknown> | null>): void;
}

const KEY = (id: string) => `fourpl-branch-${id}`;
/** A branch's layer in this browser's storage. A deleted document is kept as null, so it hides the original's copy. */
export function browserLayer(id: string): Layer {
  return {
    get() {
      try {
        const raw = localStorage.getItem(KEY(id));
        return new Map(raw ? (Object.entries(JSON.parse(raw)) as [string, Record<string, unknown> | null][]) : []);
      } catch {
        return new Map();
      }
    },
    save(docs) {
      try {
        localStorage.setItem(KEY(id), JSON.stringify(Object.fromEntries(docs)));
      } catch {
        /* storage full or unavailable: the branch still works until the page is closed */
      }
    },
  };
}
export function dropLayer(id: string) {
  try {
    localStorage.removeItem(KEY(id));
  } catch {
    /* ignore */
  }
}
/** A layer kept in memory only (tests). */
export function memoryLayer(): Layer {
  let m = new Map<string, Record<string, unknown> | null>();
  return { get: () => new Map(m), save: (d) => (m = new Map(d)) };
}

/** The original's events as the branch sees them: from its workspace, recorded by the moment it left, and with the
 *  workspace stamp taken off, since inside the branch the kernel runs it as a sandbox of its own. */
export function copyEvents(events: readonly KernelEvent[], b: Pick<BranchInfo, 'leftAt' | 'from'>): KernelEvent[] {
  const out: KernelEvent[] = [];
  for (const e of events) {
    if (!e || e.recordedAt > b.leftAt || !inWorkspace(e, b.from)) continue;
    if (e.ws === undefined) out.push(e);
    else {
      const { ws: _ws, ...rest } = e;
      out.push(rest as KernelEvent);
    }
  }
  return out;
}

function copyDoc(d: RawDoc, b: BranchInfo): RawDoc | null {
  const doc = d.data as unknown as StoredDoc & { events?: KernelEvent[] };
  if (!doc || typeof doc !== 'object') return null;
  if (doc.kind === 'event') {
    const [e] = copyEvents([doc.event], b);
    return e ? { id: d.id, data: { ...d.data, event: e } } : null;
  }
  if (Array.isArray(doc.events)) {
    const events = copyEvents(doc.events, b);
    return events.length ? { id: d.id, data: { ...d.data, events } } : null;
  }
  return null;
}

/** The original's collections a branch reads; any other collection starts empty in the branch. */
const COPIED = new Set(['events', 'archive']);

/** A branch over `base`, the backend of the workspace it left from. */
export function branchBackend(base: Backend, info: BranchInfo, layer: Layer = browserLayer(info.id)): Backend & { branch: BranchInfo } {
  const own = layer.get();
  const listeners = new Set<{ col: string; tell: () => void }>();
  const baseDocs = new Map<string, RawDoc[]>();
  const colOf = (path: string) => path.slice(0, path.lastIndexOf('/'));
  const view = (col: string): RawDoc[] => {
    const out = new Map<string, RawDoc>();
    for (const d of baseDocs.get(col) ?? []) {
      const c = copyDoc(d, info);
      if (c) out.set(d.id, c);
    }
    for (const [path, data] of own) {
      if (colOf(path) !== col) continue;
      const id = path.slice(col.length + 1);
      if (data === null) out.delete(id);
      else out.set(id, { id, data });
    }
    return [...out.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const changed = (col: string) => {
    if (timer === undefined) timer = setTimeout(() => ((timer = undefined), layer.save(own)), 300);
    queueMicrotask(() => listeners.forEach((l) => l.col === col && l.tell()));
  };
  return {
    mode: 'local',
    teamKind: base.teamKind,
    identity: base.identity,
    members: base.members,
    branch: info,
    subscribe(col, onDocs, onErr) {
      const l = { col, tell: () => onDocs(view(col), { fromCache: false }) };
      listeners.add(l);
      let off = () => {};
      if (COPIED.has(col)) {
        off = base.subscribe(
          col,
          (docs) => {
            baseDocs.set(col, docs);
            l.tell();
          },
          onErr,
        );
      } else queueMicrotask(l.tell);
      return () => {
        listeners.delete(l);
        off();
      };
    },
    async set(path, data) {
      own.set(path, JSON.parse(JSON.stringify(data)));
      changed(colOf(path));
    },
    async del(path) {
      own.set(path, null);
      changed(colOf(path));
    },
  };
}
