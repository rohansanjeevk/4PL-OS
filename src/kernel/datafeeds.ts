// The feeds a team has, in one list (#1204): every source its data comes from, what a person confirmed about it, and
// each arrival with what was taken and refused. The "Connect your data" screen (ui/ConnectData.tsx) draws from here,
// and feed health (#1205) judges the same list. Nothing is stored apart from the log:
//
//   DATA_SOURCE_SET   a source as a person confirmed it: which column is which, and the answers the file could not
//                     give (how its dates are written, the unit of its weights). The next file from it starts from this
//   DATA_IMPORTED     one file brought in: what it held, what was taken, already there and refused, and why
//   DATA_PLAN_SET     what the team said it uses, from which the list of connections to make is worked out
//
// A connection to another system (#550) and messages that reached shipments by EDI, email or a sensor are read from
// their own events, so a feed is listed whether or not it was set up here. What was refused is left out, not zero,
// where nothing records it.
import type { KernelEvent } from './types';
import type { FamilyId } from './eventfamily';
import type { SheetMapping } from './sheets';
import type { Answers } from './sheetclean';
import { hash } from './ids';
import { PARTIES, PARTY } from './ref';

export type Holds = 'shipments' | 'orders' | 'rates';
export const HOLDS: Record<Holds, { label: string; one: string; many: string; what: string }> = {
  shipments: { label: 'Shipments', one: 'shipment', many: 'shipments', what: 'Freight that is booked or moving: from, to, dates, carrier and weight. This puts it on the map.' },
  orders: { label: 'Client orders', one: 'order', many: 'orders', what: 'What clients want moved, before it is booked.' },
  rates: { label: 'Rate cards', one: 'rate card', many: 'rate cards', what: 'What carriers charge by lane, so their invoices can be checked.' },
};
export interface DataSource {
  id: string;
  /** what the team calls it: "Weekly shipment report" */
  name: string;
  holds: Holds;
  mapping: SheetMapping;
  answers: Answers;
  /** one value for every row, for what the file leaves out */
  fixed?: { client?: string; mode?: 'ocean' | 'air' | 'road' };
}
export interface ImportRecord {
  importId: string;
  sourceId: string;
  sourceName: string;
  /** the last three are written only by the server's own feeds (#1206) */
  holds: Holds | 'items' | 'status updates' | 'readings';
  file: string;
  columns: string[];
  /** rows read */
  got: number;
  /** records taken: new ones, and ones a later file added to */
  taken: number;
  updated: number;
  already: number;
  /** rows refused */
  refused: number;
  reasons: { row: number; msg: string }[];
  /** column -> how its dates were read */
  dates?: Record<string, 'dmy' | 'mdy' | 'iso'>;
  unit?: string;
  /** the shipments it created, so the import can be found again and taken back out */
  ids?: string[];
  /** a sample file, made up for practice */
  practice?: boolean;
  /** a pull by the server that failed before any row was read (#1206) */
  error?: string;
}
export interface DataPlan {
  systems: SystemId[];
  arrives: ArriveId[];
  carriers: string[];
}
export type DataFeedEvent = { type: 'DATA_SOURCE_SET'; dataSource: DataSource; /** a person confirmed the match after a change of format (#1205) */ confirmed?: boolean } | ({ type: 'DATA_IMPORTED' } & ImportRecord) | { type: 'DATA_PLAN_SET'; plan: DataPlan };
export const DATA_FEED_EVENT_FAMILY: Record<DataFeedEvent['type'], FamilyId> = { DATA_IMPORTED: 'workspace', DATA_PLAN_SET: 'workspace', DATA_SOURCE_SET: 'workspace' };

export const MAX_REASONS = 50;
export const sourceId = (holds: Holds, name: string) => `src-${holds}-${hash(name.trim().toLowerCase()).slice(0, 7)}`;
export function sourceErrors(s: DataSource): string[] {
  const e: string[] = [];
  if (!s.name.trim() || s.name.length > 80) e.push('Give the source a name of at most 80 characters.');
  if (!HOLDS[s.holds]) e.push('A source holds shipments, orders or rate cards.');
  return e;
}

// ---------- projections ----------
type Ev = { type: string; recordedAt: number; actor: string; source?: string };
/** The sources people confirmed, latest first. */
export function projectSources(events: readonly Ev[]): (DataSource & { by: string; at: number })[] {
  const m = new Map<string, DataSource & { by: string; at: number }>();
  for (const e of events) {
    if (e.type !== 'DATA_SOURCE_SET') continue;
    const s = (e as unknown as { dataSource?: DataSource }).dataSource;
    if (!s?.id || sourceErrors(s).length) continue;
    m.set(s.id, { ...s, mapping: s.mapping ?? {}, answers: s.answers ?? {}, by: e.actor, at: e.recordedAt });
  }
  return [...m.values()].sort((a, b) => b.at - a.at);
}
/** The files brought in here, newest first. */
export function projectImports(events: readonly Ev[]): (ImportRecord & { by: string; at: number })[] {
  return events
    .filter((e) => e.type === 'DATA_IMPORTED')
    .map((e) => ({ ...(e as unknown as ImportRecord), by: e.actor, at: e.recordedAt }))
    .sort((a, b) => b.at - a.at);
}
export type ImportQueue = 'attention' | 'clean' | 'practice' | 'all';
/** The Files brought in queues (#2002), from the same refused and practice facts each row states: needs
 * attention is a file with rows refused, clean is one with nothing refused (the two partition the list),
 * and practice files are the made-up samples, whatever was refused in them. */
export function filterImports<T extends { refused: number; practice?: boolean }>(list: readonly T[], queue: ImportQueue): T[] {
  if (queue === 'all') return [...list];
  if (queue === 'attention') return list.filter((r) => r.refused > 0);
  if (queue === 'clean') return list.filter((r) => r.refused === 0);
  return list.filter((r) => r.practice);
}
export function projectDataPlan(events: readonly Ev[]): DataPlan | null {
  let p: DataPlan | null = null;
  for (const e of events) if (e.type === 'DATA_PLAN_SET') p = (e as unknown as { plan: DataPlan }).plan;
  return p;
}
export const withdrawnIds = (events: readonly { type: string; shipmentId?: string }[]) => new Set(events.flatMap((e) => (e.type === 'SHIPMENT_WITHDRAWN' && e.shipmentId ? [e.shipmentId] : [])));
/** The source whose confirmed columns a new file has most of; none when fewer than four in five are there. */
export function sourceFor(sources: readonly DataSource[], holds: Holds, headers: string[]): DataSource | undefined {
  const have = new Set(headers);
  const score = (s: DataSource) => {
    const cols = Object.values(s.mapping).filter(Boolean);
    return cols.length ? cols.filter((c) => have.has(c)).length / cols.length : 0;
  };
  return sources.filter((s) => s.holds === holds && score(s) >= 0.8).sort((a, b) => score(b) - score(a))[0];
}

// ---------- the list of feeds ----------
export interface FeedRun {
  at: number;
  by: string;
  got: number;
  taken: number;
  already: number;
  /** absent where nothing records what was refused */
  refused?: number;
  reasons: { row: number; msg: string }[];
  columns?: string[];
  dates?: Record<string, 'dmy' | 'mdy' | 'iso'>;
  unit?: string;
  error?: string;
  file?: string;
  importId?: string;
}
export interface FeedSource {
  id: string;
  name: string;
  kind: 'sheet' | 'mail' | 'edi' | 'connection' | 'tracking' | 'sensor';
  holds: string;
  /** OS field -> column, as last confirmed */
  mapping?: SheetMapping;
  /** newest first; test runs are left out */
  runs: FeedRun[];
  /** false: its messages reach the log but its deliveries are not logged one by one, so a missed one cannot be seen
   *  and its health is not known */
  logged: boolean;
  simulated?: boolean;
  /** when the match was last changed, or confirmed after a change of format (#1205) */
  matchedAt?: number;
  /** a person paused the connection */
  paused?: boolean;
  /** the carrier whose feed it is */
  partyId?: string;
}
const BY_SOURCE: Record<string, { id: string; name: string; kind: FeedSource['kind'] }> = {
  edi: { id: 'feed-edi', name: 'EDI messages', kind: 'edi' },
  email: { id: 'feed-email', name: 'Carrier email', kind: 'mail' },
  document: { id: 'feed-document', name: 'Documents read', kind: 'mail' },
  link: { id: 'feed-link', name: 'Carrier status links', kind: 'tracking' },
};
const kindOf = (id: string): FeedSource['kind'] => Object.values(BY_SOURCE).find((b) => b.id === id)?.kind ?? (id.startsWith('edi:') ? 'edi' : id.startsWith('tracking:') ? 'tracking' : id === 'feed-sensor' ? 'sensor' : 'sheet');
/** The carrier behind a message, from the actor the server stamps: `edi:<party>` or `carrier:<SCAC>`. */
function carrierFeed(e: Ev): { id: string; name: string; kind: FeedSource['kind']; partyId?: string } | undefined {
  if (e.type !== 'MILESTONE') return undefined;
  if (e.source === 'edi' && e.actor?.startsWith('edi:')) {
    const party = e.actor.slice(4);
    return { id: e.actor, name: `${PARTY[party]?.name ?? party} EDI`, kind: 'edi', partyId: party };
  }
  if (!e.actor?.startsWith('carrier:')) return undefined;
  const party = PARTIES.find((p) => p.code === e.actor.slice(8));
  return { id: `tracking:${e.actor.slice(8)}`, name: `${party?.name ?? e.actor.slice(8)} tracking`, kind: 'tracking', partyId: party?.id };
}
/** When each source's match last changed. Setting the same match again is not a change, unless a person confirmed it. */
function matchTimes(events: readonly KernelEvent[]): Map<string, number> {
  const at = new Map<string, number>();
  const was = new Map<string, string>();
  for (const e of events) {
    const x = e.type === 'DATA_SOURCE_SET' ? { id: e.dataSource?.id, m: e.dataSource?.mapping, a: e.dataSource?.answers } : e.type === 'CONNECTION_SET' ? { id: e.connection?.id, m: e.connection?.mapping, a: {} } : null;
    if (!x?.id) continue;
    const key = JSON.stringify([x.m, x.a].map((o) => Object.entries(o ?? {}).filter(([, v]) => v).sort()));
    if (was.get(x.id) !== key || (e as { confirmed?: boolean }).confirmed) at.set(x.id, e.recordedAt);
    was.set(x.id, key);
  }
  return at;
}
/** Every feed the log knows of. A source set up here and never used is listed with no runs. */
export function feedSources(events: readonly KernelEvent[]): FeedSource[] {
  const out = new Map<string, FeedSource>();
  for (const s of projectSources(events)) out.set(s.id, { id: s.id, name: s.name, kind: 'sheet', holds: HOLDS[s.holds].many, mapping: s.mapping, runs: [], logged: true });
  const steps = new Map<string, FeedRun>();
  const messages = new Map<string, FeedRun[]>(); // what a route left in the log, used only where it logs no run of its own
  for (const e0 of events) {
    const e = e0 as unknown as Ev & Record<string, unknown>;
    if (e.type === 'DATA_IMPORTED') {
      const r = e as unknown as ImportRecord;
      const f = out.get(r.sourceId) ?? { id: r.sourceId, name: r.sourceName, kind: kindOf(r.sourceId), holds: HOLDS[r.holds as Holds]?.many ?? r.holds, runs: [], logged: true };
      out.set(f.id, f);
      f.runs.push({ at: e.recordedAt, by: e.actor, got: r.got, taken: r.taken, already: r.already, refused: r.refused, reasons: r.reasons ?? [], columns: r.columns, dates: r.dates, unit: r.unit, error: r.error, file: r.file, importId: r.importId });
      f.logged = true; // a route that starts logging its runs is judged from then on (#1206)
      if (r.practice) f.simulated = true;
    } else if (e.type === 'CONNECTION_SET') {
      const c = e.connection as { id: string; name: string; entity: string; mapping: SheetMapping; connectorId: string; paused?: boolean } | undefined;
      if (c?.id) out.set(c.id, { id: c.id, name: c.name, kind: 'connection', holds: c.entity, mapping: c.mapping, runs: out.get(c.id)?.runs ?? [], logged: true, simulated: c.connectorId.startsWith('sim-'), ...(c.paused ? { paused: true } : {}) });
    } else if (e.type === 'CONNECTOR_SYNCED' && !e.test) {
      const f = out.get(String(e.connectionId));
      const refused = Array.isArray(e.refused) ? (e.refused as { row: number; msg: string }[]) : [];
      f?.runs.push({ at: e.recordedAt, by: e.actor, got: Number(e.fetched), taken: Number(e.taken), already: Number(e.already), refused: Number(e.refusedCount ?? refused.length), reasons: refused, error: e.error as string | undefined, columns: e.columns as string[] | undefined, dates: e.dates as FeedRun['dates'] });
    } else if ((e.type === 'MILESTONE' && (BY_SOURCE[e.source ?? ''] || carrierFeed(e))) || e.type === 'SENSOR_READINGS') {
      const b = e.type === 'SENSOR_READINGS' ? { id: 'feed-sensor', name: 'Cargo sensors', kind: 'sensor' as const } : (carrierFeed(e) ?? BY_SOURCE[e.source!]);
      if (!out.has(b.id)) out.set(b.id, { id: b.id, name: b.name, kind: b.kind, holds: b.kind === 'sensor' ? 'readings' : 'status updates', runs: [], logged: false, ...(e.source === 'sim' || e.provider === 'sample' ? { simulated: true } : {}), });
      const f = out.get(b.id)!;
      if ('partyId' in b && typeof b.partyId === 'string') Object.assign(f, { partyId: b.partyId, name: b.name });
      // what one message or posting wrote shares its time
      const key = `${b.id}:${e.recordedAt}`;
      const run = steps.get(key);
      if (run) {
        run.got++;
        run.taken++;
      } else {
        const r: FeedRun = { at: e.recordedAt, by: e.actor, got: 1, taken: 1, already: 0, reasons: [] };
        steps.set(key, r);
        if (messages.has(b.id)) messages.get(b.id)!.push(r);
        else messages.set(b.id, [r]);
      }
    }
  }
  for (const [id, runs] of messages) if (!out.get(id)!.logged) out.get(id)!.runs = runs;
  const matched = matchTimes(events);
  for (const f of out.values()) if (matched.has(f.id)) f.matchedAt = matched.get(f.id);
  for (const f of out.values()) f.runs.sort((a, b) => b.at - a.at);
  return [...out.values()].sort((a, b) => (b.runs[0]?.at ?? 0) - (a.runs[0]?.at ?? 0));
}

// ---------- the server's side of a feed ----------
/** What only a server can do for a feed (#1206): hold a key, own a mail address, fetch a file on a schedule. The page
 *  asks through this seam and never sees a key. Off everywhere until that lands. */
export interface FeedServer {
  enabled: boolean;
  /** what it waits for, in words, while it is off */
  waits: string;
}
export const noFeedServer: FeedServer = { enabled: false, waits: 'It needs the standalone site’s server, which is being built.' };

// ---------- what to connect, and how ----------
export type SystemId = 'dynamics' | 'netsuite' | 'oracle' | 'otm' | 'other' | 'sap' | 'sap-tm' | 'sheets' | 'tally' | 'tms' | 'zoho';
export const SYSTEMS: Record<SystemId, string> = { dynamics: 'Microsoft Dynamics', netsuite: 'Oracle NetSuite', oracle: 'Oracle', otm: 'Oracle OTM', other: 'Something else', sap: 'SAP', 'sap-tm': 'SAP TM', sheets: 'Spreadsheets', tally: 'Tally', tms: 'A transport or warehouse system', zoho: 'Zoho' };
export type ArriveId = 'file' | 'mail' | 'portal' | 'edi' | 'api';
export const ARRIVES: Record<ArriveId, string> = { file: 'Files somebody saves', mail: 'Email from carriers', portal: 'Downloads from carrier websites', edi: 'EDI messages', api: 'A live link between systems' };

export interface FeedEnv {
  /** running inside Claude, a public demo, rather than on the standalone site */
  artifact: boolean;
  canSimulate: boolean;
  gmail: boolean;
  server: FeedServer;
}
export type RouteState = 'now' | 'practice' | 'waits';
export interface PlanItem {
  id: string;
  title: string;
  why: string;
  route: string;
  state: RouteState;
  /** what it waits for, or what practice means here */
  note?: string;
  go?: { route: string; tab?: string; holds?: Holds };
  done: boolean;
}
export const ROUTE_WORD: Record<RouteState, string> = { now: 'Works now', practice: 'Practice only', waits: 'Not yet' };

/** The connections to make, in the order that pays off soonest. `have` says what is already here. */
export function connectionPlan(p: DataPlan | null, env: FeedEnv, have: { shipments: number; orders: number; rates: number; status: boolean; connection: boolean }): PlanItem[] {
  const sys = new Set(p?.systems ?? []);
  const arr = new Set(p?.arrives ?? []);
  const business = (['dynamics', 'netsuite', 'oracle', 'otm', 'sap', 'sap-tm', 'tally', 'tms', 'zoho'] as SystemId[]).filter((s) => sys.has(s));
  const from = business.length ? `an export from ${business.map((s) => (s === 'tms' ? 'your transport system' : SYSTEMS[s])).join(' or ')}` : 'any spreadsheet you keep';
  const out: PlanItem[] = [
    { id: 'shipments', title: 'Your shipments', why: 'Puts your own freight on the map and starts the warnings.', route: `Drop ${from}`, state: 'now', go: { route: 'intake', tab: 'connect', holds: 'shipments' }, done: have.shipments > 0 },
  ];
  const live: Pick<PlanItem, 'state' | 'note'> = env.server.enabled ? { state: 'now' } : { state: 'waits', note: env.server.waits };
  const mail: PlanItem = {
    id: 'mail',
    title: 'Carrier updates by email',
    why: 'Keeps arrival times current without anyone typing them.',
    route: env.artifact ? 'Read from your Gmail while the page is open' : 'Forward to an address of your own',
    ...(env.artifact ? (env.gmail ? { state: 'now' as const, note: 'Only while the page is open. A person checks each one before it is posted.' } : { state: 'waits' as const, note: 'Connect Gmail in Claude first.' }) : live),
    go: env.artifact ? { route: 'intake', tab: 'email' } : undefined,
    done: have.status,
  };
  const portal: PlanItem = { id: 'status', title: 'Carrier status files', why: 'The status report a carrier’s website lets you download.', route: 'Import a file', state: 'now', go: { route: 'intake', tab: 'file' }, done: have.status };
  const edi: PlanItem = env.artifact
    ? { id: 'edi', title: 'EDI messages', why: 'Status and invoices straight from the carrier’s system.', route: 'Try the practice messages', state: 'practice', note: 'Real EDI files are read by the standalone site.', go: { route: 'intake', tab: 'file' }, done: false }
    : { id: 'edi', title: 'EDI messages', why: 'Status and invoices straight from the carrier’s system.', route: 'Dropped in the team’s inbox by the carrier', state: 'now', note: 'Set up with each carrier; the server reads the inbox every 15 minutes.', done: have.status };
  if (arr.has('mail')) out.push(mail);
  if (arr.has('portal') || (!arr.has('mail') && !arr.has('edi'))) out.push(portal);
  if (arr.has('edi')) out.push(edi);
  out.push({ id: 'rates', title: 'Carrier rates', why: 'Lets the OS check every carrier invoice against what was agreed.', route: 'Drop a rate sheet', state: 'now', go: { route: 'intake', tab: 'connect', holds: 'rates' }, done: have.rates > 0 });
  out.push({ id: 'orders', title: 'Client orders', why: 'Plans loads before they are booked.', route: `Drop ${from}`, state: 'now', go: { route: 'intake', tab: 'connect', holds: 'orders' }, done: have.orders > 0 });
  if (business.length || arr.has('api'))
    out.push({ id: 'system', title: business.length ? `A live link to ${business.map((s) => (s === 'tms' ? 'your transport system' : SYSTEMS[s])).join(' and ')}` : 'A live link to your system', why: 'Orders and items arrive by themselves.', route: 'A sign-in or key, kept on the server', ...(env.server.enabled ? { state: 'now' as const } : env.canSimulate ? { state: 'practice' as const, note: `Practise on the simulated ERP. ${env.server.waits}` } : { state: 'waits' as const, note: env.server.waits }), go: { route: 'data' }, done: have.connection });
  if (sys.has('tally')) out.push({ id: 'tally', title: 'Tally', why: 'Sends approved invoices to your accounts.', route: 'Accounting export', state: 'now', go: { route: 'audit', tab: 'acct' }, done: false });
  if (p?.carriers.length) out.push({ id: 'tracking', title: 'Live tracking from your carriers', why: 'Milestones come from the carrier without a file.', route: 'The carrier’s tracking key, kept on the server', ...live, done: false });
  out.push({ id: 'schedule', title: 'A file fetched on a schedule', why: 'Saves dropping the same report every week.', route: 'A link the server reads', ...live, done: false });
  return out;
}

export interface Unlock {
  feed: string;
  on: boolean;
  screens: { label: string; route: string; tab?: string }[];
  /** what to bring in to switch it on */
  need: string;
}
/** What works with the data that is here, and what the next feed would switch on. */
export function unlocks(have: { shipments: number; orders: number; rates: number; status: boolean }): Unlock[] {
  return [
    { feed: 'Shipments', on: have.shipments > 0, screens: [{ label: 'Live map', route: 'network', tab: 'map' }, { label: 'Shipments', route: 'shipments' }, { label: 'Exceptions', route: 'exceptions' }, { label: 'Emissions (estimate)', route: 'analytics', tab: 'co2' }], need: 'a shipments spreadsheet' },
    { feed: 'Carrier updates', on: have.status, screens: [{ label: 'Tower: what is running late', route: 'tower' }, { label: 'Predicted arrivals', route: 'twin' }], need: 'a carrier’s status file or emails' },
    { feed: 'Carrier rates', on: have.rates > 0, screens: [{ label: 'Freight audit', route: 'audit', tab: 'invoices' }, { label: 'Freight spend', route: 'analytics', tab: 'spend' }], need: 'a rate sheet' },
    { feed: 'Client orders', on: have.orders > 0, screens: [{ label: 'Orders and loads', route: 'orders', tab: 'orders' }, { label: 'Trips', route: 'orders', tab: 'trips' }], need: 'an orders spreadsheet' },
  ];
}
