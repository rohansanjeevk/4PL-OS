// The team's menu (#1406): which apps a team keeps in the left bar, starting from a ready-made set for its business.
//
// One list of ready-made menus, here, and no second list of screens: each is made of paths (paths.ts), less the apps
// that business seldom needs. A path says what one job needs, the menu says what the whole team uses, and the bar shows
// what is in both. A shipper team's hidden screens (teamkind.ts) come off first.
//
// Hiding is not a permission. Search, links, the g-key shortcuts, tours and lessons open every app as before; what a
// person may do is decided by their role (roles.ts). And it never hides a decision: Home lists what waits for a person
// in a hidden app (menuwaits.ts).
//
//   what is stored    PATH_DEFAULT_SET { scope: 'team', key: 'menu', menu: { package, apps } | null }, admin only like
//                     every path default. The latest wins; null shows everything. `apps` is the list as saved, so a
//                     later change to a ready-made menu never takes an app from a team that chose it
//   a new team        a live workspace with no menu saved, whose log is empty or began on or after MENU_SINCE, starts
//                     with the menu for its kind. An older team and the sandbox keep every app until an admin chooses
//   one person        may add an app back to their own bar; that is kept in their browser (ui/menu.tsx)
//
// Pure: no React, no storage. The first screen loads this, so it stays small.
import { APPS, PATHS, railApps, type AppId, type MenuChoice, type PathDef, type PathId } from './paths';
import { shown, type TeamKind } from './teamkind';

/** The apps a menu can hold. Home and the Academy are always within reach, so they are not a choice. */
export const MENU_APPS: AppId[] = APPS.filter((a) => a !== 'home' && a !== 'academy');

export interface MenuPackage {
  id: string;
  label: string;
  blurb: string;
  /** the kind of team it is for, when it is for one only */
  only?: TeamKind;
  /** the jobs it is made of: their apps, and the tabs they keep in front */
  paths: PathId[];
  /** apps those paths bring that this business seldom needs */
  without?: AppId[];
  /** apps no path here brings, shown with every tab */
  also?: AppId[];
}

export const PACKAGES: MenuPackage[] = [
  { id: '4pl', label: '4PLs and forwarders', blurb: 'Run freight for clients: shipments, early warnings, the agents’ proposals, orders and tenders, freight audit and client updates.', only: '4pl', paths: ['operations', 'finance', 'commercial'], without: ['globe', 'processes'], also: ['network'] },
  { id: 'finance', label: 'Finance teams', blurb: 'Check carrier invoices, recover what is owed, pay, and watch what freight costs.', paths: ['finance'], also: ['intake'] },
  { id: 'maker', label: 'Manufacturers and exporters', blurb: 'Ship your own goods: orders, shipments, carrier invoices, and the emissions papers customers and customs ask for.', paths: ['operations', 'finance', 'sustainability'], without: ['mywork', 'globe', 'ops', 'clients', 'processes', 'twin'], also: ['network'] },
  { id: 'importer', label: 'Importers and brands', blurb: 'Bring goods in: suppliers, customs papers, free time at the port, landed cost and returns.', paths: ['operations', 'finance', 'risk'], without: ['mywork', 'globe', 'ops', 'clients', 'processes', 'twin'] },
  { id: 'planner', label: 'Planners', blurb: 'Plan demand, supply, stock and lanes, and try a change before making it.', paths: ['planning'], without: ['processes'] },
  { id: 'seller', label: 'Online sellers', blurb: 'Parcels and small orders: what is on its way, what is late and what is coming back.', paths: ['operations'], without: ['mywork', 'globe', 'radar', 'ops', 'clients', 'processes'] },
  { id: 'warehouse', label: 'Warehouse operators', blurb: 'Goods in and out of a building: docks, storage, orders, returns, and what each customer is billed.', paths: ['operations'], without: ['tower', 'globe', 'radar', 'ops', 'clients', 'processes'], also: ['network', 'audit'] },
  { id: 'all', label: 'Everything', blurb: 'Every app and every tab, for a team that uses the whole OS.', paths: ['everything'] },
];

export const packageById = (id: unknown): MenuPackage | undefined => PACKAGES.find((p) => p.id === id);
export const packagesFor = (kind: TeamKind): MenuPackage[] => PACKAGES.filter((p) => !p.only || p.only === kind);
const pathsOf = (p: MenuPackage) => PATHS.filter((x) => p.paths.includes(x.id));

const inOrder = (apps: Iterable<unknown>): AppId[] => {
  const want = new Set(apps);
  return MENU_APPS.filter((a) => want.has(a));
};
/** The apps a ready-made menu starts with, in the bar's order. */
export const packageApps = (p: MenuPackage): AppId[] => inOrder([...pathsOf(p).flatMap((x) => x.apps), ...(p.also ?? [])].filter((a) => !p.without?.includes(a)));
/** The tabs it keeps in front in an app; null for all of them, as when one of its paths does not narrow that app. */
export function packageTabs(p: MenuPackage, app: AppId): Set<string> | null {
  const from = pathsOf(p).filter((x) => x.apps.includes(app));
  if (!from.length || p.also?.includes(app) || from.some((x) => !x.tabs[app])) return null;
  return new Set(from.flatMap((x) => x.tabs[app]!));
}

/** What a new team of each kind starts with. */
export const STARTER: Record<TeamKind, string> = { '4pl': '4pl', shipper: 'maker' };
/** A live log that began on or after this day (UTC) is a new team's: the day the menu arrived. */
export const MENU_SINCE = Date.UTC(2026, 11, 27);

/** `by` and `at` are absent when it is the starting menu nobody has saved. */
export type TeamMenu = MenuChoice & { by?: string; at?: number };
/** The event an admin's choice writes (`record` in the kernel adds the rest). */
export const menuEvent = (menu: MenuChoice | null) => ({ type: 'PATH_DEFAULT_SET', scope: 'team', key: 'menu', paths: null, menu });

type Ev = { type: string; recordedAt: number; actor: string };
/** The menu in force, or null for every app. `events` are one workspace's own. */
export function teamMenu(events: readonly Ev[], ctx: { live: boolean; kind: TeamKind }): TeamMenu | null {
  let last: (Ev & { menu?: unknown }) | null = null;
  let first = Infinity;
  for (const e of events) {
    if (e.recordedAt < first) first = e.recordedAt;
    if (e.type !== 'PATH_DEFAULT_SET') continue;
    const x = e as Ev & { scope?: unknown; key?: unknown; menu?: unknown };
    if (x.scope === 'team' && x.key === 'menu' && (!last || x.recordedAt >= last.recordedAt)) last = x;
  }
  if (last) {
    const m = last.menu as { package?: unknown; apps?: unknown } | null | undefined;
    const pack = packageById(m?.package);
    const apps = inOrder(Array.isArray(m?.apps) ? m.apps : []);
    if (!pack || menuError(apps, ctx.kind)) return null; // unreadable, or nothing left to show: everything
    return { package: pack.id, apps, by: last.actor, at: last.recordedAt };
  }
  if (!ctx.live || first < MENU_SINCE) return null;
  const pack = packageById(STARTER[ctx.kind])!;
  return { package: pack.id, apps: packageApps(pack) };
}

/** The apps the menu leaves out of the bar for this kind of team; `added` are the ones a person added back. */
export function hiddenApps(menu: TeamMenu | null, kind: TeamKind, added: readonly AppId[] = []): AppId[] {
  return menu ? MENU_APPS.filter((a) => shown(kind, a) && !menu.apps.includes(a) && !added.includes(a)) : [];
}

/** The left bar: the path's apps less what the menu hides, and what the person added back. Null for every app. A path
 *  the menu would leave empty is shown whole. */
export function menuRail(menu: TeamMenu | null, path: PathId, kind: TeamKind, added: readonly AppId[] = []): AppId[] | null {
  const apps = railApps(path, kind);
  const off = new Set(hiddenApps(menu, kind, added));
  if (!off.size) return apps;
  const kept = (apps ?? (['home', ...MENU_APPS] as AppId[])).filter((a) => !off.has(a) && shown(kind, a));
  const back = added.filter((a) => shown(kind, a) && !menu!.apps.includes(a) && !kept.includes(a));
  return kept.some((a) => a !== 'home') ? [...kept, ...back] : apps;
}

/** An app's tabs, with those the ready-made menu leaves out moved behind "More". The open tab stays in front. */
export function menuTabs<T extends string>(menu: TeamMenu | null, app: AppId, split: { front: T[]; more: T[] }, open?: T): { front: T[]; more: T[] } {
  const pack = menu && packageById(menu.package);
  const keep = pack ? packageTabs(pack, app) : null;
  if (!keep) return split;
  const front = split.front.filter((t) => keep.has(t) || t === open);
  if (!front.some((t) => keep.has(t))) return split;
  return { front, more: [...split.front.filter((t) => !front.includes(t)), ...split.more] };
}

/** A path's line, true to a short menu: Everything is then every app in the menu. */
export const pathBlurb = (d: PathDef, menu: TeamMenu | null, kind: TeamKind): string => (d.id === 'everything' && hiddenApps(menu, kind).length ? 'Every app in your team’s menu.' : d.blurb);

/** Why a menu cannot be saved, or null. */
export function menuError(apps: readonly string[], kind: TeamKind): string | null {
  if (apps.some((a) => !(MENU_APPS as readonly string[]).includes(a))) return 'One of the apps is not one the OS has.';
  return apps.some((a) => shown(kind, a)) ? null : 'Tick at least one app.';
}
