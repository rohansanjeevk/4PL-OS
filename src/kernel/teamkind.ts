// The kind of team (#494): a 4PL that runs freight for clients (the default), or a shipper that buys freight for
// itself. Most of the OS fits both. What does not fit a shipper is the 4PL layer on top: client billing, margin and
// revenue, cost to serve, quotes, loads shared across clients, value delivered to a client and client updates.
//
//   where it comes from   live: the team's `kind` column (…_team_kind.sql), '4pl' until that is applied or when it
//                         cannot be read. Sandbox: a practice switch kept in this browser, marked as simulated
//   one table             SHIPPER_HIDDEN below; every way into a screen asks `shown` (the rail, the address,
//                         shortcuts, the command bar, tours and lessons, and each screen's tabs)
//   words                 in a shipper team "client" reads as "business unit": a shipper's own plants and divisions
//                         stand where a 4PL's clients would

export type TeamKind = '4pl' | 'shipper';
export const TEAM_KINDS: TeamKind[] = ['4pl', 'shipper'];
export const isTeamKind = (x: unknown): x is TeamKind => x === '4pl' || x === 'shipper';

/** What a shipper team never sees: whole screens by route, tabs by screen, and measures by id. */
export const SHIPPER_HIDDEN = {
  routes: ['clients'] as readonly string[],
  tabs: {
    audit: ['billing', 'prospect'],
    analytics: ['serve', 'value', 'report', 'money'],
    orders: ['quotes', 'shared'],
  } as Readonly<Record<string, readonly string[]>>,
  measures: ['revenue', 'margin', 'marginPct'] as readonly string[],
};

/** Whether a screen, or a tab inside it, is shown to this kind of team. */
export function shown(kind: TeamKind, route: string, tab?: string): boolean {
  if (kind !== 'shipper') return true;
  if (SHIPPER_HIDDEN.routes.includes(route)) return false;
  return tab == null || !(SHIPPER_HIDDEN.tabs[route] ?? []).includes(tab);
}
/** Keep the tabs a screen shows to this kind of team; tabs are [id, label, …] tuples or objects with an id. */
export function shownTabs<T extends readonly unknown[] | { id: string }>(kind: TeamKind, route: string, tabs: readonly T[]): T[] {
  return tabs.filter((t) => shown(kind, route, String(Array.isArray(t) ? t[0] : (t as { id: string }).id)));
}
export const measureShown = (kind: TeamKind, id: string) => kind !== 'shipper' || !SHIPPER_HIDDEN.measures.includes(id);

/** "client" in a 4PL team, "business unit" in a shipper team. */
export function clientWord(kind: TeamKind, o: { plural?: boolean; capital?: boolean } = {}): string {
  const w = kind === 'shipper' ? (o.plural ? 'business units' : 'business unit') : o.plural ? 'clients' : 'client';
  return o.capital ? w[0].toUpperCase() + w.slice(1) : w;
}

export const PRACTICE_KIND_KEY = 'fourpl.practiceKind';
/** The team kind the screens follow: the team's own in the live workspace, the practice switch in the sandbox. */
export const effectiveKind = (workspace: 'live' | 'sandbox', team: TeamKind | undefined, practice: TeamKind): TeamKind => (workspace === 'live' ? (team ?? '4pl') : practice);
