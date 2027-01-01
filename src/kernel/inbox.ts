// The alerts inbox (#378): the bell in the standalone app's header and the list behind it. Its items are the
// signed-in person's own `notifications` rows, read through the Supabase seam (`Backend.alerts.myAlerts`), which
// row-level security keeps to their own rows; the worker writes rows only for contributors and admins. Whether an
// item has been read is kept in this browser, per person, so the inbox needs no table of its own.
// An item has a kind, so other things meant for a person join the same list: a note that mentions them (#379, #408)
// is an item until they open it. Its read state is the NOTE_OPENED event in the log, not this browser's set, so the
// bell and My work always agree.
import { ALERT_STATUS, type MyAlert } from './alertsettings';
import type { Note } from './notes';

export type InboxKind = 'plan' | 'radar' | 'mention' | 'webhook' | 'question';
export const INBOX_KIND_LABEL: Record<InboxKind, string> = { plan: 'Ops plan', radar: 'Radar warning', mention: 'Mention', webhook: 'Webhook', question: 'Client question' };

export interface InboxItem {
  /** unique across kinds: `${kind}:${id}` */
  key: string;
  kind: InboxKind;
  subject: string;
  at: number;
  /** how the alert went out, in words, or null when the kind has no delivery */
  status: string | null;
  /** what the item opens: the plan id for a plan, the note id for a mention */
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
    if ((a.kind !== 'plan' && a.kind !== 'radar') || !a.id || !a.ref) continue;
    const status = a.detail?.startsWith('Simulated sender') ? 'Recorded, not sent (simulated sender)' : (ALERT_STATUS[a.status] ?? a.status);
    out.push({ key: `${a.kind}:${a.id}`, kind: a.kind, subject: a.subject, at: a.createdAt, status, ref: a.ref });
  }
  return newestFirst(out);
}

/** How long a mention's subject may run before it is cut. */
export const MENTION_SUBJECT_MAX = 140;

/** Notes that mention a person and they have not opened (`mentionsFor(notes, me, { unopened: true })`) as inbox items.
 *  `who` names the author and `on` says what the note is on. Every one is unread until it is opened. */
export function fromMentions(notes: Note[], who: (id: string) => string, on: (n: Note) => string): InboxItem[] {
  return newestFirst(
    notes.map((n) => {
      const text = n.text.replace(/\s+/g, ' ').trim();
      const head = `${who(n.by)} mentioned you on ${on(n)}: `;
      const room = Math.max(20, MENTION_SUBJECT_MAX - head.length);
      return { key: `mention:${n.id}`, kind: 'mention' as const, subject: head + (text.length > room ? `${text.slice(0, room - 1)}…` : text), at: n.editedAt ?? n.at, status: null, ref: n.id };
    }),
  );
}

/** The bell's list: the person's alerts (null while they load) and their unopened mentions, newest first. Null only
 *  while the alerts load and there is no mention to show yet. */
export function inboxItems(alerts: InboxItem[] | null, mentions: InboxItem[]): InboxItem[] | null {
  if (!alerts && !mentions.length) return null;
  return newestFirst([...(alerts ?? []), ...mentions]);
}

/** Marking items read splits by kind: plans go into this browser's read set; mentions become NOTE_OPENED events,
 *  so they are left out of the set and their note ids returned. */
export function splitRead(keys: string[]): { browser: string[]; notes: string[] } {
  const browser: string[] = [];
  const notes: string[] = [];
  for (const k of keys) if (k.startsWith('mention:')) notes.push(k.slice('mention:'.length));
  else browser.push(k);
  return { browser, notes };
}

/** Items of every kind in one list, newest first; a repeated key is kept once. */
export function newestFirst(items: InboxItem[]): InboxItem[] {
  const seen = new Set<string>();
  return [...items]
    .sort((a, b) => b.at - a.at || (a.key < b.key ? -1 : 1))
    .filter((x) => (seen.has(x.key) ? false : (seen.add(x.key), true)));
}

export type InboxQueue = 'unread' | 'read' | 'all';

/** The inbox queue filter: unread and read use the same read-set meaning as the unread count, so they
 *  partition the list and the queue count never disagrees with the header. Order is kept. */
export function filterInbox(items: InboxItem[], read: ReadonlySet<string>, queue: InboxQueue): InboxItem[] {
  if (queue === 'all') return items;
  return items.filter((x) => read.has(x.key) === (queue === 'read'));
}

/** How many items have not been read. */
export function unreadCount(items: InboxItem[], read: ReadonlySet<string>): number {
  return filterInbox(items, read, 'unread').length;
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

/** Questions a client user passed on from the portal assistant (#417), for the team: read like an alert. */
export function fromPortalQuestions(events: Iterable<{ type: string; id: string; recordedAt: number }>, clientName: (id: string) => string): InboxItem[] {
  const out: InboxItem[] = [];
  for (const e of events) {
    if (e.type !== 'PORTAL_QUESTION') continue;
    const q = e as unknown as { clientId: string; question: string };
    out.push({ key: `question:${e.id}`, kind: 'question', subject: `${clientName(q.clientId)} asked: ${String(q.question).slice(0, 160)}`, at: e.recordedAt, status: null, ref: q.clientId });
  }
  return newestFirst(out);
}
