// Personal boards: charts asked for in plain words, pinned by a person, arranged, and re-run on current data
// every time the board is opened. A pin is either a rule-built chart from a question (no model, no code) or
// a view Claude wrote, whose code runs only in the sandbox (evolution.tsx runView). Pins, order and sharing
// are events owned by one person; a shared board is read-only for everyone else.
import type { FamilyId } from './eventfamily';

export type PinSource = { kind: 'question'; q: string } | { kind: 'module'; moduleId: string } | { kind: 'query'; ref: string }; // a saved workbench query (#209)
export type BoardEvent =
  | { type: 'BOARD_PINNED'; owner: string; pinId: string; title: string; view: PinSource } // `view`, since every event already has a `source`
  | { type: 'BOARD_UNPINNED'; owner: string; pinId: string }
  | { type: 'BOARD_ORDERED'; owner: string; order: string[] }
  | { type: 'BOARD_SHARED'; owner: string; shared: boolean };

/** Security-pack family of each BoardEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const BOARD_EVENT_FAMILY: Record<BoardEvent['type'], FamilyId> = {
  BOARD_PINNED: 'workspace',
  BOARD_UNPINNED: 'workspace',
  BOARD_ORDERED: 'workspace',
  BOARD_SHARED: 'workspace',
};

export interface Pin {
  id: string;
  title: string;
  source: PinSource;
  at: number;
}
export interface Board {
  owner: string;
  pins: Pin[];
  shared: boolean;
}

export function projectBoards(events: { type: string; recordedAt: number }[]): Map<string, Board> {
  const m = new Map<string, { pins: Map<string, Pin>; order: string[]; shared: boolean }>();
  const get = (o: string) => {
    let b = m.get(o);
    if (!b) m.set(o, (b = { pins: new Map(), order: [], shared: false }));
    return b;
  };
  for (const e0 of events) {
    const e = e0 as typeof e0 & Partial<Record<string, any>>;
    if (!e.type.startsWith('BOARD_') || typeof e.owner !== 'string') continue;
    const b = get(e.owner);
    if (e.type === 'BOARD_PINNED' && e.pinId && e.view?.kind) {
      b.pins.set(e.pinId, { id: e.pinId, title: String(e.title ?? '').slice(0, 90), source: e.view, at: e.recordedAt });
      if (!b.order.includes(e.pinId)) b.order.push(e.pinId);
    } else if (e.type === 'BOARD_UNPINNED' && e.pinId) {
      b.pins.delete(e.pinId);
      b.order = b.order.filter((x) => x !== e.pinId);
    } else if (e.type === 'BOARD_ORDERED' && Array.isArray(e.order)) {
      const known = (e.order as string[]).filter((x) => b.pins.has(x));
      b.order = [...known, ...b.order.filter((x) => !known.includes(x))];
    } else if (e.type === 'BOARD_SHARED') b.shared = !!e.shared;
  }
  const out = new Map<string, Board>();
  for (const [owner, b] of m) out.set(owner, { owner, pins: b.order.map((id) => b.pins.get(id)!).filter(Boolean), shared: b.shared });
  return out;
}
export type PinQueue = 'question' | 'query' | 'module' | 'all';
/** Which pins a queue shows, by the same source kind each pin card states: built by rule from a question, a
 *  saved workbench query, or written by Claude. The three kind queues partition the pins. */
export function filterPins<T extends Pick<Pin, 'source'>>(pins: readonly T[], q: PinQueue): T[] {
  if (q === 'all') return [...pins];
  return pins.filter((p) => p.source.kind === q);
}
/** Move a pin up or down; returns the new order. */
export function moved(order: string[], id: string, by: -1 | 1): string[] {
  const i = order.indexOf(id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= order.length) return order;
  const o = [...order];
  [o[i], o[j]] = [o[j], o[i]];
  return o;
}
