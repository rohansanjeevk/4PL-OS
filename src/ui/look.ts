// Looks (#1506): the same app in another dress. Current is src/index.css as it is; every other look is a stylesheet in
// ui/looks that sets the same tokens, and arrives with its typeface only when somebody chooses it. The choice and the
// light or dark setting are the person's own and stay in this browser.
export const LOOKS = [
  { id: 'current', name: 'Current', about: 'The look the app has always had.' },
  { id: 'waterline', name: 'The Waterline', about: 'Sea light, thin large headings, a lot of air.' },
  { id: 'engraved', name: 'Engraved Ledger', about: 'Drawn the way money is printed. Made for tables.' },
  { id: 'shadow', name: 'Long Shadow', about: 'Painted steel under one hard light.' },
  { id: 'mix', name: 'The Mix', about: 'The Waterline, with Freight audit as an engraved ledger.' },
] as const;
export type Look = (typeof LOOKS)[number]['id'];
export type Scheme = 'auto' | 'light' | 'dark';

// src/main.tsx looks for these two before it loads this file
const LOOK_KEY = 'fourpl.look';
const SCHEME_KEY = 'fourpl.scheme';
const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // storage switched off: the choice lasts until the page is closed
  }
};
const keep = (key: string, v: string | null) => {
  try {
    if (v == null) localStorage.removeItem(key);
    else localStorage.setItem(key, v);
  } catch {
    /* as above */
  }
};

const SHEETS: Record<Exclude<Look, 'current'>, { load: () => Promise<unknown>; fonts: string[] }> = {
  waterline: { load: () => import('./looks/waterline'), fonts: ["13px 'Look Anek'"] },
  engraved: { load: () => import('./looks/engraved'), fonts: ["13px 'Look Alegreya'", "500 13px 'Look Alegreya'", "700 13px 'Look Alegreya'", "30px 'Look Rozha'"] },
  shadow: { load: () => import('./looks/shadow'), fonts: ["13px 'Look Archivo'"] },
  mix: { load: () => import('./looks/mix'), fonts: ["13px 'Look Anek'", "13px 'Look Alegreya'", "700 13px 'Look Alegreya'", "30px 'Look Rozha'"] },
};

let look: Look = 'current';
let scheme: Scheme = 'auto';
let asked = 0;
const listeners = new Set<() => void>();
export const onLook = (f: () => void) => (listeners.add(f), () => void listeners.delete(f));
export const currentLook = () => look;
export const currentScheme = () => scheme;

/** Changes the look at once: only the page's `data-look` changes, so nothing on screen is built again and nothing typed
 *  is lost. The stylesheet and its typeface arrive first, so text moves once; a typeface that is slow is not waited for. */
export async function setLook(next: Look): Promise<void> {
  const mine = ++asked;
  if (next !== 'current') {
    const s = SHEETS[next];
    await s.load(); // a failure leaves the look as it was, and the caller says so
    await Promise.race([Promise.all(s.fonts.map((f) => document.fonts.load(f))).catch(() => undefined), new Promise((r) => setTimeout(r, 1500))]);
    if (mine !== asked) return; // another look was chosen while this one was on its way
  }
  look = next;
  if (next === 'current') delete document.documentElement.dataset.look;
  else document.documentElement.dataset.look = next;
  keep(LOOK_KEY, next === 'current' ? null : next);
  listeners.forEach((f) => f());
}

let hostScheme: string | null = null; // what the page around the app set, given back on "As my device"
export function setScheme(next: Scheme) {
  const root = document.documentElement;
  if (scheme === 'auto') hostScheme = root.getAttribute('data-theme');
  scheme = next;
  if (next !== 'auto') root.setAttribute('data-theme', next);
  else if (hostScheme) root.setAttribute('data-theme', hostScheme);
  else root.removeAttribute('data-theme');
  keep(SCHEME_KEY, next === 'auto' ? null : next);
  listeners.forEach((f) => f());
}

/** Before the first screen is drawn: puts back what this person chose. Waits for nobody who stays on Current. */
export function startLook(): Promise<void> | undefined {
  const s = read(SCHEME_KEY);
  if (s === 'light' || s === 'dark') setScheme(s);
  const l = read(LOOK_KEY);
  if (l && l !== 'current' && LOOKS.some((x) => x.id === l)) return setLook(l as Look).catch(() => undefined);
}
