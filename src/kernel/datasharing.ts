// Data-sharing agreement (#545): a team may share some of its data, anonymised, in return for a discount on 4PL OS.
// This file holds the agreement and the anonymiser. Nothing here sends anything: the pooling itself needs a server
// (#546), and rows reach it only through `sources.sharing` (a `SharingSink`), which does nothing in the artifact.
//
//   uses        four, each switched on separately: pooled rate benchmarks, marketplace matching, training models,
//               lessons and playbooks. Each has plain-language terms: what is shared, how it is anonymised and
//               what is never shared (names, client and carrier names, contacts, documents, margins)
//   terms       one version for all four (`TERMS_VERSION`). Consent counts only for the version it was given to:
//               when the terms change, every use is off until an admin agrees again
//   consent     `DATA_SHARING_SET {uses, termsVersion}`, admin only (roles.ts), the whole set each time, with who
//               and when from the event itself. It takes effect when it is recorded: a use switched off stops
//               all sharing for that use from that moment; what was already shared is for the server to delete
//               (#546). The log keeps every change, so the history is the list of events
//   rows        `previewRows` turns the team's shipments, accepted load tenders, audited invoice base lines and
//               resolved exceptions into the rows each use would share: lane by region (never a place), unit,
//               ISO week, prices rounded to two significant figures, counts, and medians rounded to half a day
//               or an hour. No client, carrier, place, person or reference; no revenue, cost of service or
//               margin; no documents, notes or free text. A group is shared only when it holds at least
//               `MIN_ROWS` records from at least `MIN_CLIENTS` clients and no client holds more than
//               `MAX_CLIENT_SHARE` of it, so no single client's figure can be read from a row
//   window      records from the last `HISTORY_DAYS` days up to now
//   workspaces  only the live workspace's agreement can ever lead to sharing: `handOff` returns nothing in the
//               sandbox, whose rows are simulated and shown as such
import * as clock from './clock';
import type { ExceptionState, KernelEvent, Mode, ShipmentState } from './types';
import type { InvoiceState } from './audit';
import type { LoadState } from './orders';
import type { Workspace } from './work';
import { collectPrices, isoWeek, unitText } from './ownindex';
import type { FamilyId } from './eventfamily';

export type SharingUse = 'benchmarks' | 'marketplace' | 'models' | 'lessons';
export const USES: SharingUse[] = ['benchmarks', 'marketplace', 'models', 'lessons'];
export type UseSwitches = Record<SharingUse, boolean>;
export const NO_USES: UseSwitches = { benchmarks: false, marketplace: false, models: false, lessons: false };

/** The terms in force. Changing any text below that changes what is shared means a new version. */
export const TERMS_VERSION = '1.0';
export const TERMS_DATE = '19 Dec 2026';
export const HISTORY_DAYS = 365;
export const MIN_ROWS = 3;
export const MIN_CLIENTS = 2;
export const MAX_CLIENT_SHARE = 0.75;

/** What is never shared, whatever is switched on. */
export const NEVER_SHARED = [
  'Names of clients, carriers, people or the team itself',
  'Exact places: addresses, sites, ports and airports (only the region)',
  'Contacts: email addresses, phone numbers, drivers',
  'Documents, photos, notes, comments and any free text',
  'Shipment, order, booking, invoice and container references',
  'Revenue, what clients pay, cost to serve and margin',
];

export interface UseTerms {
  label: string;
  /** what the pool does with it, in one sentence */
  purpose: string;
  shared: string[];
  how: string[];
}
const COMMON_HOW = [
  'Lane by region (for example "West and central India → Netherlands"), never the place',
  'Week of the year, never the day or time',
  `A row only when at least ${MIN_ROWS} records from at least ${MIN_CLIENTS} clients stand behind it and no client holds more than ${Math.round(MAX_CLIENT_SHARE * 100)}% of them`,
];
export const TERMS: Record<SharingUse, UseTerms> = {
  benchmarks: {
    label: 'Pooled rate benchmarks',
    purpose: 'Prices from many teams are pooled into a benchmark per lane, unit and week, shown only when enough teams and prices stand behind a figure.',
    shared: ['Prices carriers accepted on load tenders and the base freight on audited carrier invoices, per unit (container, kg or truck trip), in rupees', 'How many prices each row stands for'],
    how: [...COMMON_HOW, 'The middle price of the group, rounded to two significant figures; never a single price'],
  },
  marketplace: {
    label: 'Marketplace matching',
    purpose: 'The volume a team moves per lane and week helps match shippers and carriers with capacity on the same lanes.',
    shared: ['How many shipments started on a lane in a week', 'Their total weight, as a band (under 1 t, 1 to 10 t, 10 to 50 t, over 50 t)'],
    how: COMMON_HOW,
  },
  models: {
    label: 'Training models',
    purpose: 'Planned and actual transit times train the arrival-time, risk and pricing models every team uses.',
    shared: ['Delivered shipments per lane and week', 'Planned transit and actual delay against plan, as medians rounded to half a day'],
    how: COMMON_HOW,
  },
  lessons: {
    label: 'Lessons and playbooks',
    purpose: 'How exceptions were closed, and how long that took, feeds the lessons and playbooks offered to every team.',
    shared: ['Resolved exceptions by rule, mode and the coded reason they were closed with', 'Hours to resolve, as a median rounded to the hour'],
    how: ['Mode only, no lane', COMMON_HOW[1], COMMON_HOW[2], 'Only the coded reason: comments and notes are never shared'],
  },
};

/** The discount while sharing is on. The rate is set by the owner later; while 4PL OS is free there is nothing to discount. */
export const DISCOUNT = {
  free: true,
  text: '4PL OS is free for now, so there is no discount to apply yet. When paid plans start, teams that share data will pay a lower rate, set by the owner; the more uses switched on, the larger the discount.',
};

// ---------- consent ----------
export type SharingEvent = { type: 'DATA_SHARING_SET'; uses: UseSwitches; termsVersion: string };

/** Security-pack family of each SharingEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const SHARING_EVENT_FAMILY: Record<SharingEvent['type'], FamilyId> = {
  DATA_SHARING_SET: 'people',
};

export interface ConsentEntry {
  at: number; // takes effect from this moment
  by: string;
  uses: UseSwitches;
  termsVersion: string;
  /** the uses this change switched on and off, against the entry before */
  on: SharingUse[];
  off: SharingUse[];
}
export interface Agreement {
  /** every change, oldest first */
  history: ConsentEntry[];
  /** the switches as last set, whatever terms they were given to */
  switches: UseSwitches;
  termsVersion: string | null;
  /** consent was given to older terms: nothing is shared until an admin agrees to the current ones */
  stale: boolean;
}

export const cleanUses = (x: unknown): UseSwitches => {
  const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  return { benchmarks: o.benchmarks === true, marketplace: o.marketplace === true, models: o.models === true, lessons: o.lessons === true };
};
/** Why a change cannot be recorded; empty when it can. Consent can be given only to the terms in force. */
export function sharingErrors(e: { uses?: unknown; termsVersion?: unknown }): string[] {
  const err: string[] = [];
  if (!e.uses || typeof e.uses !== 'object') err.push('Say which uses are on and off.');
  if (e.termsVersion !== TERMS_VERSION) err.push(`Consent can only be given to the terms in force (version ${TERMS_VERSION}).`);
  return err;
}

/** The agreement from the log: every DATA_SHARING_SET in the order it was recorded. */
export function projectSharing(events: readonly KernelEvent[]): Agreement {
  const evs = events
    .filter((e) => e.type === 'DATA_SHARING_SET')
    .map((e) => e as Extract<KernelEvent, { type: 'DATA_SHARING_SET' }>)
    .sort((a, b) => a.occurredAt - b.occurredAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const history: ConsentEntry[] = [];
  let prev = NO_USES;
  for (const e of evs) {
    if (typeof e.termsVersion !== 'string') continue;
    const uses = cleanUses(e.uses);
    history.push({ at: e.occurredAt, by: e.actor, uses, termsVersion: e.termsVersion, on: USES.filter((u) => uses[u] && !prev[u]), off: USES.filter((u) => !uses[u] && prev[u]) });
    prev = uses;
  }
  const last = history[history.length - 1];
  return { history, switches: last ? last.uses : NO_USES, termsVersion: last?.termsVersion ?? null, stale: !!last && last.termsVersion !== TERMS_VERSION && USES.some((u) => last.uses[u]) };
}

/** Whether the team had consented to a use at a moment, under the given terms (the ones in force by default). */
export function consented(a: Agreement, use: SharingUse, at: number, terms = TERMS_VERSION): boolean {
  let cur: ConsentEntry | undefined;
  for (const h of a.history) if (h.at <= at) cur = h;
  return !!cur && cur.termsVersion === terms && cur.uses[use];
}
export const activeUses = (a: Agreement, at: number) => USES.filter((u) => consented(a, u, at));
/** The spells a use was on, oldest first; `to` is absent while it is still on. */
export function consentSpells(a: Agreement, use: SharingUse, terms = TERMS_VERSION): { from: number; to?: number }[] {
  const out: { from: number; to?: number }[] = [];
  for (const h of a.history) {
    const on = h.termsVersion === terms && h.uses[use];
    const open = out.length && out[out.length - 1].to == null;
    if (on && !open) out.push({ from: h.at });
    else if (!on && open) out[out.length - 1].to = h.at;
  }
  return out;
}

// ---------- anonymiser ----------
export interface PlaceLike {
  country: string;
  lat: number;
  lon: number;
}
const COUNTRY: Record<string, string> = { IN: 'India', CN: 'China', SG: 'Singapore', AE: 'United Arab Emirates', NL: 'Netherlands', DE: 'Germany', US: 'United States', GB: 'United Kingdom', FR: 'France', BE: 'Belgium', IT: 'Italy', ES: 'Spain', JP: 'Japan', KR: 'South Korea', VN: 'Vietnam', TH: 'Thailand', MY: 'Malaysia', ID: 'Indonesia', LK: 'Sri Lanka', BD: 'Bangladesh', SA: 'Saudi Arabia' };
/** The region a place lies in: a zone of India, or the country elsewhere. Never the place itself. */
export function regionOf(p: PlaceLike | undefined): string {
  if (!p) return 'Unknown region';
  if (p.country === 'IN') {
    if (p.lon >= 84) return 'East India';
    if (p.lat >= 23.5) return 'North India';
    if (p.lat < 16) return 'South India';
    return 'West and central India';
  }
  return COUNTRY[p.country] ?? `Country ${p.country}`;
}

export interface SharedRow {
  use: SharingUse;
  mode: Mode;
  /** regions; the lessons use carries none */
  from?: string;
  to?: string;
  week: string;
  /** records behind the row */
  n: number;
  values: Record<string, string | number>;
}
export const COLUMNS: Record<SharingUse, { key: string; label: string }[]> = {
  benchmarks: [
    { key: 'series', label: 'Price from' },
    { key: 'unit', label: 'Per' },
    { key: 'priceInr', label: 'Middle price (₹, rounded)' },
  ],
  marketplace: [
    { key: 'shipments', label: 'Shipments' },
    { key: 'weight', label: 'Total weight' },
  ],
  models: [
    { key: 'plannedDays', label: 'Planned transit (days, median)' },
    { key: 'delayDays', label: 'Delay against plan (days, median)' },
  ],
  lessons: [
    { key: 'rule', label: 'Exception' },
    { key: 'reason', label: 'Closed with' },
    { key: 'resolveH', label: 'Hours to resolve (median)' },
  ],
};

export interface SharingInputs {
  shipments: Iterable<ShipmentState>;
  loads: Iterable<LoadState>;
  invoices: Iterable<InvoiceState>;
  exceptions: Iterable<ExceptionState>;
  /** a place by id (the reference data, with the team's own places) */
  place: (id: string) => PlaceLike | undefined;
  now: number;
}
export interface DroppedGroups {
  use: SharingUse;
  groups: number;
  records: number;
}
export interface Preview {
  rows: SharedRow[];
  dropped: DroppedGroups[];
}

export const round2sf = (v: number) => (v > 0 && Number.isFinite(v) ? Number(v.toPrecision(2)) : 0);
const halfDay = (ms: number) => Math.round(ms / 432e5) / 2;
const median = (s: number[]) => {
  const a = [...s].sort((x, y) => x - y);
  return a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2;
};
export function weightBand(kg: number): string {
  if (kg < 1000) return 'under 1 t';
  if (kg < 10000) return '1 to 10 t';
  if (kg < 50000) return '10 to 50 t';
  return 'over 50 t';
}
/** Whether a group hides every single client in it. */
export function hidesClients(clients: readonly string[]): boolean {
  if (clients.length < MIN_ROWS) return false;
  const by = new Map<string, number>();
  for (const c of clients) by.set(c, (by.get(c) ?? 0) + 1);
  return by.size >= MIN_CLIENTS && Math.max(...by.values()) / clients.length <= MAX_CLIENT_SHARE;
}

interface Rec {
  key: string;
  client: string;
  mode: Mode;
  from?: string;
  to?: string;
  week: string;
  attrs: Record<string, string>;
  v: number[];
}
function group(use: SharingUse, recs: Rec[], make: (g: Rec[]) => Record<string, string | number>): { rows: SharedRow[]; dropped: DroppedGroups } {
  const groups = new Map<string, Rec[]>();
  for (const r of recs) {
    const g = groups.get(r.key);
    if (g) g.push(r);
    else groups.set(r.key, [r]);
  }
  const rows: SharedRow[] = [];
  const dropped: DroppedGroups = { use, groups: 0, records: 0 };
  for (const g of groups.values()) {
    if (!hidesClients(g.map((r) => r.client))) {
      dropped.groups++;
      dropped.records += g.length;
      continue;
    }
    const f = g[0];
    rows.push({ use, mode: f.mode, ...(f.from ? { from: f.from, to: f.to } : {}), week: f.week, n: g.length, values: { ...f.attrs, ...make(g) } });
  }
  rows.sort((a, b) => (a.week < b.week ? 1 : a.week > b.week ? -1 : 0) || `${a.mode}${a.from}${a.to}`.localeCompare(`${b.mode}${b.from}${b.to}`));
  return { rows, dropped };
}

const SERIES_SHARED = { quote: 'Accepted load tender', invoice: 'Audited invoice' } as const;

/** The rows each use would share now, already anonymised, and what was held back as too small to hide a client. */
export function previewRows(x: SharingInputs, uses: readonly SharingUse[] = USES): Preview {
  const since = x.now - HISTORY_DAYS * 864e5;
  const inWindow = (t: number | undefined) => t != null && t >= since && t <= x.now;
  const ships = [...x.shipments];
  const byId = new Map(ships.map((s) => [s.id, s]));
  const reg = (id: string) => regionOf(x.place(id));
  const out: Preview = { rows: [], dropped: [] };
  const add = (r: { rows: SharedRow[]; dropped: DroppedGroups }) => {
    out.rows.push(...r.rows);
    out.dropped.push(r.dropped);
  };

  if (uses.includes('benchmarks')) {
    const loads = [...x.loads];
    const invoices = [...x.invoices];
    const clientOf = new Map<string, string>();
    for (const l of loads) for (const leg of l.legs) for (const t of leg.tenders) clientOf.set(t.id, l.clientId);
    for (const inv of invoices) for (const m of inv.matches) if (m.shipmentId) clientOf.set(`${inv.id}:${m.n}`, byId.get(m.shipmentId)?.plan.clientId ?? '?');
    const recs: Rec[] = [];
    for (const p of collectPrices({ rfqs: [], loads, invoices, shipments: byId })) {
      if (p.series === 'bid' || !inWindow(p.at)) continue;
      const from = reg(p.from),
        to = reg(p.to),
        week = isoWeek(p.at).key,
        unit = unitText(p.unit);
      recs.push({ key: `${p.series}|${p.mode}|${from}|${to}|${unit}|${week}`, client: clientOf.get(p.ref) ?? '?', mode: p.mode, from, to, week, attrs: { series: SERIES_SHARED[p.series], unit }, v: [p.inr] });
    }
    add(group('benchmarks', recs, (g) => ({ priceInr: round2sf(median(g.map((r) => r.v[0]))) })));
  }

  if (uses.includes('marketplace')) {
    const recs: Rec[] = [];
    for (const s of ships) {
      const leg = s.plan.legs[0];
      const start = leg?.milestones[0]?.plannedAt ?? s.createdAt;
      if (!leg || !inWindow(start)) continue;
      const mode = s.modes[0] ?? leg.mode,
        from = reg(s.plan.origin ?? leg.from),
        to = reg(s.plan.destination ?? s.plan.legs[s.plan.legs.length - 1].to),
        week = isoWeek(start).key;
      recs.push({ key: `${mode}|${from}|${to}|${week}`, client: s.plan.clientId, mode, from, to, week, attrs: {}, v: [s.plan.weightKg || 0] });
    }
    add(group('marketplace', recs, (g) => ({ shipments: g.length, weight: weightBand(g.reduce((a, r) => a + r.v[0], 0)) })));
  }

  if (uses.includes('models')) {
    const recs: Rec[] = [];
    for (const s of ships) {
      const leg = s.plan.legs[0];
      const start = leg?.milestones[0]?.plannedAt;
      if (!leg || start == null || s.actualDelivery == null || !inWindow(s.actualDelivery) || !(s.plannedEta > start)) continue;
      const mode = s.modes[0] ?? leg.mode,
        from = reg(s.plan.origin ?? leg.from),
        to = reg(s.plan.destination ?? s.plan.legs[s.plan.legs.length - 1].to),
        week = isoWeek(s.actualDelivery).key;
      recs.push({ key: `${mode}|${from}|${to}|${week}`, client: s.plan.clientId, mode, from, to, week, attrs: {}, v: [s.plannedEta - start, s.actualDelivery - s.plannedEta] });
    }
    add(group('models', recs, (g) => ({ plannedDays: halfDay(median(g.map((r) => r.v[0]))), delayDays: halfDay(median(g.map((r) => r.v[1]))) })));
  }

  if (uses.includes('lessons')) {
    const recs: Rec[] = [];
    for (const e of x.exceptions) {
      if (e.state !== 'resolved' || !e.reason || e.resolvedAt == null || !inWindow(e.resolvedAt)) continue;
      const s = byId.get(e.shipmentId);
      if (!s) continue;
      const mode = s.plan.legs.find((l) => l.seq === e.legSeq)?.mode ?? s.modes[0] ?? s.plan.legs[0]?.mode;
      if (!mode) continue;
      const week = isoWeek(e.resolvedAt).key;
      recs.push({ key: `${e.rule}|${mode}|${e.reason}|${week}`, client: s.plan.clientId, mode, week, attrs: { rule: e.rule, reason: e.reason }, v: [Math.max(0, e.resolvedAt - e.openedAt)] });
    }
    add(group('lessons', recs, (g) => ({ resolveH: Math.round(median(g.map((r) => r.v[0])) / 36e5) })));
  }
  return out;
}

// ---------- hand-off ----------
export interface SharingBatch {
  use: SharingUse;
  termsVersion: string;
  /** consent for this use took effect at */
  consentFrom: number;
  madeAt: number;
  rows: SharedRow[];
}
/**
 * The batches that may leave the team now: only uses consented now under the terms in force, only in the live
 * workspace. A withdrawn use gives no batch from the moment it was switched off.
 */
export function handOff(a: Agreement, preview: Preview, ctx: { ws: Workspace; now: number }): SharingBatch[] {
  if (ctx.ws !== 'live') return [];
  return activeUses(a, ctx.now).map((use) => {
    const spells = consentSpells(a, use);
    return { use, termsVersion: TERMS_VERSION, consentFrom: spells[spells.length - 1].from, madeAt: ctx.now, rows: preview.rows.filter((r) => r.use === use) };
  });
}

/**
 * Whether a published playbook may go beyond the team: only while the team's data-sharing agreement (#545) includes
 * "lessons and playbooks", consented under the terms in force, at `at` (the wall clock: consent is a real-world act).
 */
export function sharingAllowed(events: readonly { type: string }[], at = clock.now()): boolean {
  return consented(projectSharing(events as readonly KernelEvent[]), 'lessons', at);
}
