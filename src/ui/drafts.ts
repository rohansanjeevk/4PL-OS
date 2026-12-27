// Text a person has typed but not saved (#1164). Each draft belongs to the exception, shipment or claim it was started
// on, by its key, so it can only be saved there: a screen that moves on to another record reads that record's draft.
// Held in memory for as long as the page is open. Never written to browser storage: it can hold client details.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { KernelApi } from '@/kernel/kernel';
import type { NoteTarget } from '@/kernel/notes';
import type { ExceptionState } from '@/kernel/types';

type Who = Pick<KernelApi, 'workspace' | 'me'>;
interface Slot {
  v: unknown;
  /** being saved: it no longer holds its record on screen, and must not be saved twice */
  saving?: boolean;
}

const slots = new Map<string, Slot>();
const listeners = new Set<() => void>();
let version = 0;
const changed = () => {
  version++;
  listeners.forEach((f) => f());
};
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
const put = (key: string, s: Slot | null) => {
  if (s) slots.set(key, s);
  else if (!slots.delete(key)) return;
  changed();
};

const prefix = (k: Who, t: NoteTarget) => `${k.workspace}|${k.me}|${t.kind}|${t.id}|`;

/** True while something typed about this record, or a form open on it, is not saved yet. */
export function hasDraft(k: Who, t: NoteTarget): boolean {
  const p = prefix(k, t);
  for (const [key, s] of slots) if (!s.saving && key.startsWith(p)) return true;
  return false;
}

/** hasDraft, kept current. */
export const useHasDraft = (k: Who, t: NoteTarget) => useSyncExternalStore(subscribe, () => hasDraft(k, t));

/** Change a draft from outside its own form. */
export function editDraft<T>(k: Who, t: NoteTarget, field: string, f: (cur: T | undefined) => T) {
  const key = prefix(k, t) + field;
  put(key, { v: f(slots.get(key)?.v as T | undefined) });
}

/** One form's draft. `value` is null when there is none. `save` clears it once saved and keeps it if saving fails;
 *  both act on the record the form was on when they were called, whatever is on screen by then. */
export function useDraft<T>(k: Who, t: NoteTarget, field: string) {
  const key = prefix(k, t) + field;
  useSyncExternalStore(subscribe, () => version);
  const slot = slots.get(key);
  return {
    value: (slot?.v ?? null) as T | null,
    saving: !!slot?.saving,
    set: (v: T | null) => put(key, v == null ? null : { v }),
    save: async (f: () => Promise<unknown>) => {
      const cur = slots.get(key);
      if (cur?.saving) return;
      if (cur) put(key, { ...cur, saving: true });
      try {
        await f();
        put(key, null);
      } catch (e) {
        if (cur) put(key, { ...(slots.get(key) ?? cur), saving: false });
        throw e;
      }
    },
  };
}

/** Marks a record as being worked on while a dialog about it is open, so the screen stays on it. */
export function useHold(k: Who, t: NoteTarget, field: string, open: boolean) {
  const key = prefix(k, t) + field;
  useEffect(() => {
    if (!open) return;
    put(key, { v: true });
    return () => put(key, null);
  }, [key, open]);
}

/** Whether to stay on a record that has left the list: yes while it has a draft, and then until another is picked, so
 *  the person sees what they saved. */
export function useStay(k: Who, t: NoteTarget | null, listed: boolean): boolean {
  const held = useRef<string | null>(null);
  if (!t || listed || (held.current && held.current !== t.id)) held.current = null;
  if (t && !listed && hasDraft(k, t)) held.current = t.id;
  return !!t && held.current === t.id;
}

// An exception nobody has worked on disappears from the log's projection when its condition clears, so the last sight
// of it is kept here, for as long as there is text about it.
const seen = new Map<string, ExceptionState>();

/** The exception as it is now or, if it is gone, as it was last seen, marked as cleared. */
export function lastSeen(live: ExceptionState | undefined, id: string | null): ExceptionState | undefined {
  if (live) {
    seen.set(live.id, live);
    return live;
  }
  const x = id ? seen.get(id) : undefined;
  return x && { ...x, state: x.state === 'resolved' ? 'resolved' : 'cleared' };
}

/** Exceptions that have gone from a shipment while there is text about them. */
export function useGone(k: Who, shipmentId: string, live: readonly ExceptionState[]): ExceptionState[] {
  const kept = useRef(new Set<string>());
  useSyncExternalStore(subscribe, () => version);
  const ids = new Set(live.map((x) => x.id));
  for (const x of live) seen.set(x.id, x);
  const out: ExceptionState[] = [];
  for (const x of seen.values()) {
    if (x.shipmentId !== shipmentId || ids.has(x.id)) continue;
    if (hasDraft(k, { kind: 'exception', id: x.id })) kept.current.add(x.id);
    if (kept.current.has(x.id)) out.push(lastSeen(undefined, x.id)!);
  }
  return out;
}
