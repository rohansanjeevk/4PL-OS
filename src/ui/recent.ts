// What this person opened last, for the top of the command palette (#1073). Kept in this browser, one list per workspace
// so that practice shipments never show among live ones. Only a kind and an id are ever written: names, details and
// amounts stay out of browser storage, and the palette works them out afresh from what the person can open now.
export interface Recent {
  kind: 'ship' | 'app';
  id: string;
}
const KEEP = 12;
const key = (ws: string) => `fourpl.recent.${ws}`;

/** The kind and the id, and nothing else a caller or an older list may carry. */
const bare = ({ kind, id }: Recent): Recent => ({ kind, id });

/** Newest first, each thing once. */
export const addRecent = (list: readonly Recent[], x: Recent): Recent[] => [x, ...list.filter((y) => y.kind !== x.kind || y.id !== x.id)].slice(0, KEEP).map(bare);

export function recents(ws: string): Recent[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(key(ws)) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is Recent => (x?.kind === 'ship' || x?.kind === 'app') && typeof x.id === 'string').map(bare) : [];
  } catch {
    return []; // storage unavailable, or not ours
  }
}

export function remember(ws: string, x: Recent) {
  try {
    localStorage.setItem(key(ws), JSON.stringify(addRecent(recents(ws), x)));
  } catch {
    /* storage unavailable */
  }
}
