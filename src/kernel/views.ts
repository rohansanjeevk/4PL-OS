import type { FamilyId } from './eventfamily';
// Saved views: a person's named filters on Shipments and Exceptions. Each one is an event, owned by the
// person who saved it and shown only to them; saving the same name again replaces it, and removing it is
// another event.
export type ViewPage = 'shipments' | 'exceptions';
/** Pages a person asked for and kept (#1411, kernel/pages/spec.ts): whose they are is the event's actor. `page` is a description
 *  with no figures in it, and is checked again each time it is opened. */
export type KeptPageEvent = { type: 'PAGE_KEPT'; pageId: string; question: string; page: unknown; by: 'claude' | 'rules' } | { type: 'PAGE_REMOVED'; pageId: string };
export type ViewEvent = KeptPageEvent | { type: 'VIEW_SAVED'; owner: string; page: ViewPage; name: string; filter: Record<string, string>; removed?: boolean };

/** Security-pack family of each ViewEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const VIEW_EVENT_FAMILY: Record<ViewEvent['type'], FamilyId> = {
  VIEW_SAVED: 'workspace',
  PAGE_KEPT: 'workspace',
  PAGE_REMOVED: 'workspace',
};

export interface SavedView {
  page: ViewPage;
  name: string;
  filter: Record<string, string>;
  at: number;
}
const keyOf = (page: string, name: string) => `${page}|${name.trim().toLowerCase()}`;
export function projectViews(events: { type: string; recordedAt: number }[], owner: string): SavedView[] {
  const m = new Map<string, SavedView>();
  for (const e0 of events) {
    const e = e0 as typeof e0 & Partial<Extract<ViewEvent, { type: 'VIEW_SAVED' }>>;
    if (e.type !== 'VIEW_SAVED' || e.owner !== owner || !e.page || !e.name) continue;
    const key = keyOf(e.page, e.name);
    if (e.removed) m.delete(key);
    else m.set(key, { page: e.page, name: e.name.trim(), filter: cleanFilter(e.filter ?? {}), at: e.recordedAt });
  }
  return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
}
/** Only short string values are kept; a hand-over set of ids is not part of a saved view. */
export function cleanFilter(f: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(f)) if (typeof v === 'string' && v && k !== 'ids' && k !== 'idsLabel' && v.length <= 200) out[k] = v;
  return out;
}
export const sameFilter = (a: Record<string, unknown>, b: Record<string, unknown>) => JSON.stringify(Object.entries(cleanFilter(a)).sort()) === JSON.stringify(Object.entries(cleanFilter(b)).sort());
