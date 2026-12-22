import type { FamilyId } from './eventfamily';
// "Start here" (#544): the role a person says they work in, and the order the guide's tours and the Academy's
// tracks are offered in for that role. Pure: no React, no storage.
//
// The choice is an event, TOUR_ROLE_SET, written by the person with `k.record(…, 'tours', key)`, so it follows
// them to any browser, like a saved view. The latest one by them wins. A viewer cannot write events, so the screen
// keeps a viewer's choice in this browser instead (ui/StartHere.tsx).

export type TourRole = 'operations' | 'finance' | 'management' | 'admin';

export type TourRoleEvent = { type: 'TOUR_ROLE_SET'; role: TourRole };

/** Security-pack family of each TourRoleEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const TOUR_ROLE_EVENT_FAMILY: Record<TourRoleEvent['type'], FamilyId> = {
  TOUR_ROLE_SET: 'workspace',
};

export const TOUR_ROLES: { id: TourRole; label: string; blurb: string }[] = [
  { id: 'operations', label: 'Operations', blurb: 'You run shipments day to day: problems, carriers and keeping clients informed.' },
  { id: 'finance', label: 'Finance', blurb: 'You check carrier invoices, bill clients and close the month.' },
  { id: 'management', label: 'Management', blurb: 'You lead the team or the account: service, cost and risk across the book.' },
  { id: 'admin', label: 'Admin', blurb: 'You set the OS up: people and roles, master data, agreed values and the inputs.' },
];

export const isTourRole = (r: unknown): r is TourRole => TOUR_ROLES.some((x) => x.id === r);

/** The person's latest choice, if they have made one. */
export function myTourRole(events: readonly { type: string; recordedAt: number; actor: string }[], me: string): { role: TourRole; at: number } | undefined {
  let best: { role: TourRole; at: number } | undefined;
  for (const e0 of events) {
    if (e0.type !== 'TOUR_ROLE_SET' || e0.actor !== me) continue;
    const role = (e0 as unknown as Partial<TourRoleEvent>).role;
    if (!isTourRole(role)) continue;
    if (!best || e0.recordedAt >= best.at) best = { role, at: e0.recordedAt };
  }
  return best;
}

/** Every app, in the order its tour is offered to each role. Each list holds every app once; the Academy is last for all. */
export const APP_ORDER: Record<TourRole, string[]> = {
  operations: ['tower', 'mywork', 'shipments', 'exceptions', 'intake', 'clients', 'orders', 'processes', 'radar', 'globe', 'ops', 'twin', 'network', 'audit', 'analytics', 'data', 'evolution', 'home', 'academy'],
  finance: ['tower', 'audit', 'processes', 'analytics', 'orders', 'clients', 'shipments', 'exceptions', 'mywork', 'network', 'intake', 'ops', 'twin', 'radar', 'globe', 'data', 'evolution', 'home', 'academy'],
  management: ['tower', 'analytics', 'processes', 'globe', 'radar', 'twin', 'ops', 'clients', 'audit', 'orders', 'network', 'shipments', 'exceptions', 'mywork', 'intake', 'evolution', 'data', 'home', 'academy'],
  admin: ['data', 'network', 'tower', 'processes', 'audit', 'ops', 'evolution', 'intake', 'analytics', 'clients', 'orders', 'shipments', 'exceptions', 'mywork', 'radar', 'globe', 'twin', 'home', 'academy'],
};

/** The longer tours by area (ui/tours.ts), in order for each role. The story comes first for everyone: it loads the demo data. */
export const AREA_ORDER: Record<TourRole, string[]> = {
  operations: ['story', 'day', 'disruption', 'clients', 'commercial', 'carriers', 'money', 'analytics', 'setup'],
  finance: ['story', 'money', 'carriers', 'commercial', 'analytics', 'day', 'clients', 'disruption', 'setup'],
  management: ['story', 'analytics', 'disruption', 'money', 'commercial', 'clients', 'carriers', 'day', 'setup'],
  admin: ['story', 'setup', 'money', 'day', 'disruption', 'analytics', 'carriers', 'commercial', 'clients'],
};

/**
 * Academy tracks that suit each role, matched on the track's id and title, so a track added later is placed
 * without editing this file. A track that matches comes first; the rest keep the Academy's own order.
 */
export const TRACK_HINTS: Record<TourRole, RegExp> = {
  operations: /first-day|first day|operat|desk|exception|shipment|disrupt|carrier|tower|road|ocean/i,
  finance: /financ|money|billing|invoice|audit|business|cost|pay/i,
  management: /manag|lead|business|analytic|report|plan|commercial/i,
  admin: /admin|setup|set up|data|master/i,
};

/** Items in the order listed for the role; anything not listed keeps its place after them. Stable. */
export function orderBy<T>(items: readonly T[], idOf: (t: T) => string, order: readonly string[]): T[] {
  const rank = (t: T) => {
    const i = order.indexOf(idOf(t));
    return i < 0 ? order.length : i;
  };
  return items
    .map((t, i) => ({ t, i }))
    .sort((a, b) => rank(a.t) - rank(b.t) || a.i - b.i)
    .map((x) => x.t);
}

export const orderApps = <T extends { app: string }>(tours: readonly T[], role: TourRole | undefined): T[] => (role ? orderBy(tours, (t) => t.app, APP_ORDER[role]) : [...tours]);
export const orderAreas = <T extends { id: string }>(tours: readonly T[], role: TourRole | undefined): T[] => (role ? orderBy(tours, (t) => t.id, AREA_ORDER[role]) : [...tours]);
export function orderTracks<T extends { id: string; title: string }>(tracks: readonly T[], role: TourRole | undefined): T[] {
  if (!role) return [...tracks];
  const hint = TRACK_HINTS[role];
  return tracks
    .map((t, i) => ({ t, i, m: hint.test(`${t.id} ${t.title}`) ? 0 : 1 }))
    .sort((a, b) => a.m - b.m || a.i - b.i)
    .map((x) => x.t);
}
