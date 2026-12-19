// The alerts inbox (#378): the bell in the standalone app's header and the list behind it. Its items are the
// signed-in person's own `notifications` rows, read through the Supabase seam (`Backend.alerts.myAlerts`), which
// row-level security keeps to their own rows; the worker writes rows only for contributors and admins. Whether an
// item has been read is kept in this browser, per person, so the inbox needs no table of its own.
// An item has a kind, so other things meant for a person (a mention in a note, #379) can join the same list.
import { ALERT_STATUS, type MyAlert } from './alertsettings';

export type InboxKind = 'plan' | 'mention';
export const INBOX_KIND_LABEL: Record<InboxKind, string> = { plan: 'Ops plan', mention: 'Mention' };

export interface InboxItem {
  /** unique across kinds: `${kind}:${id}` */
  key: string;
  kind: InboxKind;
  subject: string;
  at: number;
  /** how the alert went out, in words, or null when the kind has no delivery */
  status: string | null;
  /** what the item opens: the plan id for a plan */
  ref: string;
}

/** How often the bell asks again, in milliseconds. The notifications table is not in the realtime feed. */
export const INBOX_POLL_MS = 60_000;
/** How many of the newest alerts the bell reads. */
export const INBOX_LIMIT = 50;

/** A person's alerts as inbox items. Rows of a kind the inbox does not know are left out. */
export function fromAlerts(alerts: MyAlert[]): InboxItem[] {
  const out: InboxItem[] = [];
  for (const a of alerts) {
    if (a.kind !== 'plan' || !a.id || !a.ref) continue;
    out.push({ key: `plan:${a.id}`, kind: 'plan', subject: a.subject, at: a.createdAt, status: ALERT_STATUS[a.status] ?? a.status, ref: a.ref });
  }
  return newestFirst(out);
}

/** Items of every kind in one list, newest first; a repeated key is kept once. */
export function newestFirst(items: InboxItem[]): InboxItem[] {
  const seen = new Set<string>();
  return [...items]
    .sort((a, b) => b.at - a.at || (a.key < b.key ? -1 : 1))
    .filter((x) => (seen.has(x.key) ? false : (seen.add(x.key), true)));
}

/** How many items have not been read. */
export function unreadCount(items: InboxItem[], read: ReadonlySet<string>): number {
  let n = 0;
  for (const x of items) if (!read.has(x.key)) n++;
  return n;
}

/** The count as the bell shows it. */
export function bellText(n: number): string {
  return n > 99 ? '99+' : String(n);
}

/** The read set after marking some items read. Keys no longer in the list are dropped, so it cannot grow forever. */
export function markRead(read: ReadonlySet<string>, keys: string[], items: InboxItem[]): Set<string> {
  const live = new Set(items.map((x) => x.key));
  const out = new Set<string>();
  for (const k of [...read, ...keys]) if (live.has(k)) out.add(k);
  return out;
}

// ---- kept in the browser ----

interface KV {
  getItem: (k: string) => string | null;
  setItem: (k: string, v: string) => void;
}
const store = (): KV | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};

// item keys hold the row id, which is unique across teams, so one set per person is enough
export const readKey = (person: string) => `fourpl.inbox.read:${person}`;

export function loadRead(person: string, kv: KV | null = store()): Set<string> {
  try {
    const v = JSON.parse(kv?.getItem(readKey(person)) ?? '[]');
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function saveRead(person: string, read: ReadonlySet<string>, kv: KV | null = store()): void {
  try {
    kv?.setItem(readKey(person), JSON.stringify([...read]));
  } catch {
    // storage full or blocked: the count is right until the page is reloaded
  }
}

// ---- opening a plan from the inbox ----
// The ops room keeps the plan it shows in its own state. The inbox leaves the plan id here, then goes to the ops
// room, which takes it when it opens (or at once, if it is already open).

let pendingPlan: string | null = null;
const listeners = new Set<(id: string) => void>();

export function requestPlan(id: string): void {
  if (listeners.size) for (const f of listeners) f(id);
  else pendingPlan = id;
}

/** For the ops room: called with a plan id asked for by the inbox, at once if one is waiting and whenever one is
 * asked for later. Each request is taken once. */
export function onPlanRequest(f: (id: string) => void): () => void {
  listeners.add(f);
  if (pendingPlan) {
    const id = pendingPlan;
    pendingPlan = null;
    f(id);
  }
  return () => void listeners.delete(f);
}
