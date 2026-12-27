// What people asked for about customs papers, and how long to wait for an answer (#1186, #1238). A leaf: the kernel reads
// it for the sandbox's answers without loading the customs check.
import type { FamilyId } from './eventfamily';

const H = 3600_000;
const D = 24 * H;
export interface Holder {
  role: 'supplier' | 'carrier' | 'bill holder';
  /** null when no paper names them: never guessed */
  name: string | null;
  /** the holder is our client: a message to them always waits for a person */
  client: boolean;
}
export interface Asked {
  id: string;
  forShipment: string;
  holder: Holder;
  gaps: string[];
  subject: string;
  body: string;
}
export type CustomsReadyEvent = { type: 'CUSTOMS_ASKED'; asked: Asked };
/** Security-pack family (#487). */
export const CUSTOMS_READY_EVENT_FAMILY: Record<CustomsReadyEvent['type'], FamilyId> = { CUSTOMS_ASKED: 'shipments' };

export type AskedState = Asked & { by: string; at: number };
type Ev = { type: string; recordedAt: number; actor: string };
/** What people have asked for, by shipment, oldest first. */
export function projectAsked(events: Iterable<Ev>): Map<string, AskedState[]> {
  const out = new Map<string, AskedState[]>();
  const seen = new Set<string>();
  for (const e0 of events) {
    if (e0.type !== 'CUSTOMS_ASKED') continue;
    const e = e0 as Ev & CustomsReadyEvent;
    if (!e.asked?.id || !e.asked.forShipment || !Array.isArray(e.asked.gaps) || seen.has(e.asked.id)) continue;
    seen.add(e.asked.id);
    out.set(e.asked.forShipment, [...(out.get(e.asked.forShipment) ?? []), { ...e.asked, by: e.actor, at: e.recordedAt }]);
  }
  return out;
}
/** When each open gap was last asked for; a gap that changed has a new id and has not been asked for. */
export const askedFor = (gap: string, asked: readonly AskedState[]) => [...asked].reverse().find((a) => a.gaps.includes(gap));

/** In the sandbox a day's wait for an answer takes three minutes, and the screens say so. */
export const PRACTICE_DAY = 3 * 60_000;
/** An answer that has come in, from the item waiting in Intake. */
export interface Answered {
  askId: string;
  itemId: string;
  /** nobody has dealt with it yet */
  pending: boolean;
  /** they said when it will come */
  promised?: number;
}
/** When to remind: a day after asking, sooner when little time is left (a quarter of it, four hours at least), or once a promised day has passed. */
export function remindAt(a: Pick<AskedState, 'at'>, due: number, live: boolean, promised?: number): number {
  const wait = live ? Math.min(D, Math.max(4 * H, (due - a.at) / 4)) : PRACTICE_DAY;
  return Math.max(a.at + wait, promised != null ? promised + (live ? 4 * H : PRACTICE_DAY / 6) : 0);
}
type Item = { id: string; status: string; papers?: { askId: string; promised?: number } };
export const answersIn = (staging: Iterable<Item>): Answered[] => [...staging].flatMap((s) => (s.papers ? [{ askId: s.papers.askId, itemId: s.id, pending: s.status === 'pending', ...(s.papers.promised ? { promised: s.papers.promised } : {}) }] : []));
