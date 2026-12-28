// The standalone site without an account (#1625): `/?try` opens the app on a practice copy kept in this browser. Imported
// first in `main.tsx`, because it must act before anything reads the browser's storage.
//
// The practice copy never meets a team's data. Everything the app keeps in the browser goes on a shelf of its own (each key
// gets a prefix), so the workspace somebody last had open, their drafts, a branch in this tab and any key added later stay
// apart both ways, by one rule and not key by key. The team's documents (IndexedDB) and the sign-in belong to the Supabase
// client, which is never loaded here. Only how the app looks is shared.
import { supabaseConfig } from './providers/backendconfig';

const SHELF = 'practice/';
const SHARED = new Set(['fourpl.look', 'fourpl.scheme']);

/** Whether a sign-in is kept in this browser, read without the Supabase client: it keeps one under sb-<project>-auth-token. */
export function signedInHere(store: Storage): boolean {
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (k && /^sb-.+-auth-token$/.test(k) && /refresh_token/.test(store.getItem(k) ?? '')) return true;
  }
  return false;
}
/** The same store, seen through the prefix. */
export function shelf(store: Storage): Storage {
  const name = (k: string) => (SHARED.has(k) ? k : SHELF + k);
  const keys = () => Array.from({ length: store.length }, (_, i) => store.key(i)!).filter((k) => k.startsWith(SHELF)).map((k) => k.slice(SHELF.length));
  return {
    getItem: (k) => store.getItem(name(k)),
    setItem: (k, v) => store.setItem(name(k), v),
    removeItem: (k) => store.removeItem(name(k)),
    key: (i) => keys()[i] ?? null,
    clear: () => keys().forEach((k) => store.removeItem(SHELF + k)),
    get length() {
      return keys().length;
    },
  };
}
const asked = (search: string) => new URLSearchParams(search).has('try');

/** A signed-in person's link never opens the practice copy: they get their team. */
function decide(): boolean {
  if (typeof window === 'undefined' || window.claude?.use || !supabaseConfig() || !asked(location.search)) return false;
  try {
    return !signedInHere(localStorage);
  } catch {
    return true; // storage switched off: nobody can be signed in
  }
}
export const inPractice = decide();
if (inPractice)
  for (const name of ['localStorage', 'sessionStorage'] as const)
    try {
      const own = shelf(window[name]);
      Object.defineProperty(window, name, { configurable: true, get: () => own });
    } catch {
      /* storage switched off: the copy lasts until the page is closed */
    }

/** Both load the page afresh, so nothing from the one is still in memory in the other. */
export const TRY_URL = '?try';
export const signInUrl = () => location.pathname;
