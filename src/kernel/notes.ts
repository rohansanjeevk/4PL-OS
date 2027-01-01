import type { FamilyId } from './eventfamily';
// Notes with @mentions (#379): the team discusses a shipment, an exception or a claim in plain text and pulls a
// colleague in. Three events, all written by a contributor or above (the default in roles.ts):
//
//   NOTE_ADDED   a note on one target, with the ids of the people it mentions
//   NOTE_EDITED  a new text (and mentions) for a note, by its author only; the earlier versions stay in history
//   NOTE_OPENED  the person who wrote it has seen the note, so it leaves their My work
//
// Opened is an event, like HANDOVER_READ, not a browser flag: state is projected from the log (rule 1), and it
// follows the person to another device. Viewers write nothing, so only contributors and admins are offered as
// people to mention (`mentionable`).
//
// Notes are internal. They are written against their own aggregate (`_note:<id>`, shipment id `_note`), never the
// shipment's own id, so they do not enter a shipment's projection, its tamper-evident chain, the archive, the
// client-safe copy (`client_safe` in supabase/migrations is an allowlist without them) or anything built from it:
// client updates, the portal, client exports and report packs. tests/logic/notestest.ts checks that.
//
// The rules (length, author-only edits) are enforced here in the projection as well as in the command, because the
// database lets any contributor write any event.
export const NOTE_MAX = 2000;
export const MENTION_MAX = 20;
export type NoteTargetKind = 'shipment' | 'exception' | 'claim';
export interface NoteTarget {
  kind: NoteTargetKind;
  id: string;
}
export const TARGET_LABEL: Record<NoteTargetKind, string> = { shipment: 'shipment', exception: 'exception', claim: 'claim' };

export type NoteEvent =
  | { type: 'NOTE_ADDED'; noteId: string; target: NoteTarget; text: string; mentions: string[] }
  | { type: 'NOTE_EDITED'; noteId: string; text: string; mentions: string[] }
  | { type: 'NOTE_OPENED'; noteId: string };

/** Security-pack family of each NoteEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const NOTE_EVENT_FAMILY: Record<NoteEvent['type'], FamilyId> = {
  NOTE_ADDED: 'exceptions',
  NOTE_EDITED: 'exceptions',
  NOTE_OPENED: 'exceptions',
};

export const NOTE_TYPES = ['NOTE_ADDED', 'NOTE_EDITED', 'NOTE_OPENED'] as const;
/** The aggregate a note's events are written against: never a shipment's own id. */
export const NOTE_SHIPMENT = '_note';
export const noteAggregate = (noteId: string) => `_note:${noteId}`;

export interface NoteVersion {
  text: string;
  mentions: string[];
  at: number;
}
export interface Note {
  id: string;
  target: NoteTarget;
  by: string;
  at: number;
  text: string;
  mentions: string[];
  /** when the latest edit was made; absent for a note never edited */
  editedAt?: number;
  /** every version, oldest first; the last is the current text */
  history: NoteVersion[];
  /** who has opened it */
  openedBy: Set<string>;
}

export interface Person {
  id: string;
  name: string;
  role?: 'viewer' | 'contributor' | 'admin';
}

const KINDS = new Set<string>(['shipment', 'exception', 'claim']);
const cleanMentions = (m: unknown, author: string): string[] =>
  Array.isArray(m) ? [...new Set(m.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 120 && x !== author))].slice(0, MENTION_MAX) : [];
const okText = (t: unknown): t is string => typeof t === 'string' && t.trim().length > 0 && t.length <= NOTE_MAX;

/** Why a note cannot be saved, in plain words; empty when it can. `people` is the team list when one is known. */
export function noteErrors(text: string, mentions: string[], people?: Person[]): string[] {
  const out: string[] = [];
  const t = text.trim();
  if (!t) out.push('Write something first.');
  if (t.length > NOTE_MAX) out.push(`A note is at most ${NOTE_MAX.toLocaleString('en-GB')} characters; this one is ${t.length.toLocaleString('en-GB')}.`);
  if (mentions.length > MENTION_MAX) out.push(`Mention at most ${MENTION_MAX} people.`);
  if (people) {
    const can = new Set(mentionable(people).map((p) => p.id));
    if (mentions.some((m) => !can.has(m))) out.push('Mention only people on the team who can work in the app.');
  }
  return out;
}

/** People a note may mention: team members who can write, so they can open it. Viewers write nothing. */
export const mentionable = (people: Person[]) => people.filter((p) => p.role !== 'viewer');

type Ev = { type: string; id?: string; actor: string; recordedAt: number; occurredAt?: number } & Record<string, unknown>;

export function projectNotes(events: readonly { type: string; actor: string; recordedAt: number }[]): Map<string, Note> {
  const evs = (events as readonly Ev[]).filter((e) => e.type === 'NOTE_ADDED' || e.type === 'NOTE_EDITED' || e.type === 'NOTE_OPENED');
  evs.sort((a, b) => a.recordedAt - b.recordedAt || String(a.id ?? '').localeCompare(String(b.id ?? '')));
  const notes = new Map<string, Note>();
  const early: Ev[] = [];
  const apply = (e: Ev) => {
    const id = typeof e.noteId === 'string' ? e.noteId : '';
    if (!id) return;
    if (e.type === 'NOTE_ADDED') {
      const tg = e.target as Partial<NoteTarget> | undefined;
      if (notes.has(id) || !tg || !KINDS.has(String(tg.kind)) || typeof tg.id !== 'string' || !tg.id || !okText(e.text)) return;
      const mentions = cleanMentions(e.mentions, e.actor);
      const text = e.text.trim();
      notes.set(id, { id, target: { kind: tg.kind as NoteTargetKind, id: tg.id }, by: e.actor, at: e.recordedAt, text, mentions, history: [{ text, mentions, at: e.recordedAt }], openedBy: new Set() });
      return;
    }
    const n = notes.get(id);
    if (!n) {
      early.push(e);
      return;
    }
    if (e.type === 'NOTE_EDITED') {
      // only the author edits; a note over the limit or empty is ignored, whoever wrote it
      if (e.actor !== n.by || !okText(e.text)) return;
      const mentions = cleanMentions(e.mentions, n.by);
      n.text = e.text.trim();
      n.mentions = mentions;
      n.editedAt = e.recordedAt;
      n.history.push({ text: n.text, mentions, at: e.recordedAt });
    } else n.openedBy.add(e.actor);
  };
  for (const e of evs) apply(e);
  // an edit or an open recorded before its note (clocks differ between devices) still counts
  for (const e of early) if (notes.has(String(e.noteId))) apply(e);
  return notes;
}

/** The notes on one shipment, exception or claim, oldest first. */
export function notesFor(notes: Map<string, Note>, target: NoteTarget): Note[] {
  return [...notes.values()].filter((n) => n.target.kind === target.kind && n.target.id === target.id).sort((a, b) => a.at - b.at);
}

export type NoteQueue = 'attention' | 'mentions' | 'edited' | 'all';

/** The Team notes list queue filter (#2008, part of #564): needs attention is a note that mentions me and I
 *  have not seen yet (the same facts the note row highlights), mentions is any note mentioning someone, edited
 *  is a note with an earlier version. Defined once here so filter and rows never disagree. */
export function filterNotes<T extends Pick<Note, 'by' | 'mentions' | 'editedAt' | 'openedBy'>>(list: readonly T[], queue: NoteQueue, me: string): T[] {
  if (queue === 'all') return [...list];
  if (queue === 'attention') return list.filter((n) => n.by !== me && n.mentions.includes(me) && !n.openedBy.has(me));
  if (queue === 'mentions') return list.filter((n) => n.mentions.length > 0);
  return list.filter((n) => n.editedAt != null);
}

/** The notes that mention a person, newest first. `unopened` keeps only those they have not opened yet: what My
 *  work shows, and what the alerts inbox (#378) can read. A note edited to drop the person no longer counts. */
export function mentionsFor(notes: Map<string, Note>, userId: string, opts: { unopened?: boolean } = {}): Note[] {
  return [...notes.values()]
    .filter((n) => n.by !== userId && n.mentions.includes(userId) && (!opts.unopened || !n.openedBy.has(userId)))
    .sort((a, b) => b.at - a.at);
}

/** People for the mention list where no team roster is known (the artifact, local storage): those already seen
 *  acting in the log, never the simulator, the system, sensors, links or the practice names. */
export function peopleFromLog(events: readonly { actor: string }[], me: string, nameOf: (id: string) => string): Person[] {
  const ids = new Set<string>([me]);
  for (const e of events) {
    const a = e.actor;
    if (!a || a === 'sim' || a === 'system' || a === 'local-user' || a.includes(':')) continue;
    ids.add(a);
  }
  return [...ids].map((id) => ({ id, name: nameOf(id) }));
}
