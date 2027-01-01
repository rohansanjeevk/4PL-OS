// Cost of lateness: what a day late actually costs on one shipment, built from parts that each say where
// they come from.
//
//   Client penalty   per day late, per late shipment, and a cap, agreed with the client (entered by a person)
//   Stock-out        per order line, per day, at a receiving site, for lines needed within a week of the
//                    shipment's planned delivery (the lines a late arrival can actually leave short)
//   Line stoppage    per day at a site whose lines on this shipment are needed within two days of plan
//   Fallback         the flat figure per client tier, used only when none of the above is known, and
//                    labelled as an assumption
//
// The twin charges a shipment's cost for each future in which it lands past its mode's allowance:
// per late shipment once, plus per day for the days beyond, up to the cap. Every screen that costs lateness
// (the ops room, the twin, the stress test, promise dates) reads the same model.
import type { ShipmentState } from './types';
import { CLIENT, LOC } from './ref';
import { linesOf } from './stock';
import type { FamilyId } from './eventfamily';

const D = 864e5;
export type LatenessEvent = { type: 'LATENESS_SET'; scope: 'client' | 'site'; key: string; values: LatenessValues | null };

/** Security-pack family of each LatenessEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const LATENESS_EVENT_FAMILY: Record<LatenessEvent['type'], FamilyId> = {
  LATENESS_SET: 'terms',
};

export interface LatenessValues {
  perDay?: number; // client: INR per day late
  perLate?: number; // client: INR once per late shipment
  cap?: number; // client: most charged per shipment
  stockoutPerLineDay?: number; // site: INR per order line short per day
  stoppagePerDay?: number; // site: INR per day the site's line stands
  note?: string; // where the figure comes from (a contract clause, a plant controller's estimate…)
}
export interface Setting extends LatenessValues {
  by: string;
  at: number;
}
export interface LatenessSettings {
  clients: Map<string, Setting>;
  sites: Map<string, Setting>;
}
const okInr = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1e9;
export function cleanValues(v: LatenessValues): LatenessValues {
  const out: LatenessValues = {};
  for (const k of ['perDay', 'perLate', 'cap', 'stockoutPerLineDay', 'stoppagePerDay'] as const) if (okInr(v[k])) out[k] = v[k];
  if (typeof v.note === 'string' && v.note.trim()) out.note = v.note.trim().slice(0, 200);
  return out;
}
export function projectLateness(events: { type: string; recordedAt: number; actor: string }[]): LatenessSettings {
  const s: LatenessSettings = { clients: new Map(), sites: new Map() };
  for (const e0 of events) {
    const e = e0 as typeof e0 & Partial<LatenessEvent>;
    if (e.type !== 'LATENESS_SET' || !e.key || (e.scope !== 'client' && e.scope !== 'site')) continue;
    const m = e.scope === 'client' ? s.clients : s.sites;
    if (!e.values) m.delete(e.key);
    else m.set(e.key, { ...cleanValues(e.values), by: e.actor, at: e.recordedAt });
  }
  return s;
}

export type LatenessQueue = 'attention' | 'set' | 'all';
/** The client or site rows in one queue (#2004): needs attention is nothing set, costs set is an
 *  entry held, or all, using the same set/nothing-set fact each row states. The two queues
 *  partition the rows. Order is kept. */
export function filterLatenessRows<T extends { cur?: Setting }>(rows: readonly T[], queue: LatenessQueue): T[] {
  if (queue === 'all') return [...rows];
  return rows.filter((r) => (queue === 'set' ? !!r.cur : !r.cur));
}

export interface CostPart {
  label: string;
  perDay: number;
  perLate: number;
  source: string; // who set it, or "assumption"
}
export interface LateCost {
  perDay: number;
  perLate: number;
  cap?: number;
  parts: CostPart[];
  assumed: boolean; // only the fallback is known
}
export const STOCKOUT_WINDOW_D = 7;
export const STOPPAGE_WINDOW_D = 2;
export const FALLBACK = { standard: 18000, premium: 45000 }; // INR per day late, by client tier

/** What lateness costs on this shipment, with each part and its source. */
export function lateCostOf(s: ShipmentState, st: LatenessSettings, fallback = FALLBACK, nameOf: (id: string) => string = (x) => x): LateCost {
  const parts: CostPart[] = [];
  const src = (x: Setting) => `set by ${nameOf(x.by)} on ${new Date(x.at).toISOString().slice(0, 10)}${x.note ? ` (${x.note})` : ''}`;
  const c = st.clients.get(s.plan.clientId);
  if (c && (c.perDay || c.perLate)) parts.push({ label: `${CLIENT[s.plan.clientId]?.short ?? s.plan.clientId} late-delivery penalty`, perDay: c.perDay ?? 0, perLate: c.perLate ?? 0, source: src(c) });
  const lines = linesOf(s);
  const bySite = new Map<string, { soon: number; urgent: number }>();
  for (const l of lines) {
    const site = l.site ?? s.plan.destination;
    const r = bySite.get(site) ?? { soon: 0, urgent: 0 };
    const slack = l.needBy - s.plannedEta;
    if (slack <= STOCKOUT_WINDOW_D * D) r.soon++;
    if (slack <= STOPPAGE_WINDOW_D * D) r.urgent++;
    bySite.set(site, r);
  }
  const sites = bySite.size ? bySite : new Map([[s.plan.destination, { soon: 0, urgent: 0 }]]);
  for (const [site, r] of sites) {
    const x = st.sites.get(site);
    if (!x) continue;
    if (x.stockoutPerLineDay && r.soon) parts.push({ label: `Stock-out at ${LOC[site]?.name ?? site}: ${r.soon} order line${r.soon === 1 ? '' : 's'} needed within ${STOCKOUT_WINDOW_D} days of plan`, perDay: x.stockoutPerLineDay * r.soon, perLate: 0, source: src(x) });
    if (x.stoppagePerDay && r.urgent) parts.push({ label: `Line stoppage at ${LOC[site]?.name ?? site}: ${r.urgent} line${r.urgent === 1 ? '' : 's'} needed within ${STOPPAGE_WINDOW_D} days of plan`, perDay: x.stoppagePerDay, perLate: 0, source: src(x) });
  }
  if (!parts.length) {
    const premium = CLIENT[s.plan.clientId]?.sla === 'premium';
    const rate = premium ? fallback.premium : fallback.standard;
    return { perDay: rate, perLate: 0, parts: [{ label: `Flat figure for a ${premium ? 'premium' : 'standard'} client`, perDay: rate, perLate: 0, source: 'assumption: nothing agreed or entered for this client or site' }], assumed: true };
  }
  return { perDay: parts.reduce((a, p) => a + p.perDay, 0), perLate: parts.reduce((a, p) => a + p.perLate, 0), cap: c?.cap || undefined, parts, assumed: false };
}
/** The cost of one future: once per late shipment, plus per day beyond the allowance, up to the cap. */
export function chargeFor(lc: { perDay: number; perLate: number; cap?: number }, daysLate: number): number {
  if (daysLate <= 0) return 0;
  const v = lc.perLate + lc.perDay * daysLate;
  return lc.cap != null ? Math.min(lc.cap, v) : v;
}

/** The cost model the twin takes: each shipment's own cost, with the flat figures as the fallback. */
export function costModelFrom(st: LatenessSettings, fallback = FALLBACK, nameOf?: (id: string) => string) {
  return { standard: fallback.standard, premium: fallback.premium, of: (s: ShipmentState) => lateCostOf(s, st, fallback, nameOf) };
}
