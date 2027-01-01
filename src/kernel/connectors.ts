// The connector framework (#550): one way every ERP, TMS or WMS integration plugs into the OS.
//
// A connector declares what it reads (orders, items) and what it could write back, and hands over records in its own
// field names. A saved connection maps those names to the OS's fields; a sync reads the records through the same
// checked readers the spreadsheet import uses (sheets.readOrders, product.readProducts), so a record that does not fit
// is refused with its reason and never guessed (rule 7). Orders take deterministic ids from their PO, so a repeat sync
// writes nothing new. Each sync, test runs included, is an event: what came in, what was taken, what was already
// there, what was refused and why, and how many attempts it took.
//
// Connectors that hold credentials run on the server (#551, #552); this file is the seam and the log. The only
// provider in the browser is the simulated ERP, which runs in the sandbox only (rule 6) and says so (rule 8).
import type { Order } from './orders';
import { dateFormat } from './intl';
import { sampleOrders } from './orders';
import type { Product, ProductMaster } from './product';
import { readProducts, sampleProductRows } from './product';
import type { RowError, SheetKind, SheetMapping } from './sheets';
import { guessMapping, readOrders, SHEET_KINDS } from './sheets';
import { CLIENT, LOC } from './ref';
import { hash } from './ids';
import type { FamilyId } from './eventfamily';
import type { ShipperPlanning } from './practiceshipper';
import type { DateStyle } from './sheetclean';

export type ConnectorEntity = 'orders' | 'items';
export const ENTITY_SHEET: Record<ConnectorEntity, SheetKind> = { orders: 'orders', items: 'products' };
export const ENTITY_WORD: Record<ConnectorEntity, string> = { orders: 'orders', items: 'items' };

export type ExternalRecord = Record<string, string>;
export interface Connector {
  id: string;
  name: string;
  kind: 'ERP' | 'TMS' | 'WMS';
  reads: ConnectorEntity[];
  /** what it could write back once a server provider exists; nothing is written back from the browser */
  writes: string[];
  simulated: boolean;
  /** the connector's records for one entity, in its own field names; may throw (a timeout, a refusal) */
  // shipper: set only by the sandbox practising as a shipper (#494); a simulated connector's records are then the practice shipper's
  fetch(entity: ConnectorEntity, ctx: { now: number; attempt: number; run: number; shipper?: ShipperPlanning }): Promise<ExternalRecord[]>;
}

export interface Connection {
  id: string;
  connectorId: string;
  name: string;
  entity: ConnectorEntity;
  mapping: SheetMapping; // OS field key -> the connector's field name
  paused: boolean;
  /** A person’s choice for columns that cannot settle their own order. */
  dateStyle?: DateStyle;
  /** Exact source text a person has matched to a known place, for this connection only. */
  placeAliases?: Record<string, string>;
}
export interface SyncRun {
  connectionId: string;
  entity: ConnectorEntity;
  test: boolean;
  fetched: number;
  taken: number;
  already: number;
  refused: { row: number; ref?: string; msg: string }[];
  attempts: number;
  error?: string;
  /** every refused record, where `refused` keeps only the first 50 (#1205) */
  refusedCount?: number;
  /** the field names the connector sent, and how the dates in each read, so feed health can see a change of format */
  columns?: string[];
  dates?: Record<string, DateOrder>;
}
export type DateOrder = 'dmy' | 'mdy' | 'iso';
export type ConnectorEvent = { type: 'CONNECTION_SET'; connection: Connection; /** a person confirmed the mapping after the format changed (#1205) */ confirmed?: boolean } | ({ type: 'CONNECTOR_SYNCED' } & SyncRun);

/** Security-pack family of each ConnectorEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const CONNECTOR_EVENT_FAMILY: Record<ConnectorEvent['type'], FamilyId> = {
  CONNECTION_SET: 'people',
  CONNECTOR_SYNCED: 'orders',
};

export const MAX_ATTEMPTS = 3;
export const MAX_REFUSED_LOGGED = 50;

// ---------- the simulated ERP (sandbox only) ----------
const ERP_ORDER_FIELDS = ['Purchasing document', 'Sold-to party', 'Shipping point', 'Ship-to location', 'Material availability', 'Requested delivery', 'Incoterms', 'Material', 'Short text', 'Order quantity', 'Gross weight (KG)', 'Volume (M3)'];
const day = (t: number) => Math.floor(t / 864e5);
const when = (t: number, tz: string) => {
  const p = Object.fromEntries(dateFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(t).map((x) => [x.type, x.value]));
  // year first: 03-01-2027 fits both day first and month first, so on days 1 to 12 every order would be refused
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
};
/** The simulated ERP's open orders for a day: the same records all day, so a second sync finds them all already in. Two records do not fit, on purpose. */
export function simErpOrders(now: number, shipper?: ShipperPlanning): ExternalRecord[] {
  const orders = sampleOrders(5, day(now) * 864e5, 9000 + day(now), shipper);
  const out: ExternalRecord[] = [];
  for (const o of orders)
    for (const l of o.lines)
      out.push(
        Object.fromEntries(
          ERP_ORDER_FIELDS.map((f, i) => [
            f,
            [`ERP-${o.ref}`, CLIENT[o.clientId].short, LOC[o.origin].code, LOC[o.destination].code, when(o.readyAt, LOC[o.origin].tz), when(o.requiredAt, LOC[o.destination].tz).slice(0, 10), o.incoterm, l.sku, l.description, String(l.qty), String(l.weightKg), String(l.volumeCbm)][i],
          ]),
        ),
      );
  const o = orders[0];
  if (o) {
    out.push({ ...out[0], 'Purchasing document': `ERP-${o.ref}-X`, 'Sold-to party': 'Nobody Ltd' });
    out.push({ ...out[0], 'Purchasing document': `ERP-${o.ref}-W`, 'Gross weight (KG)': 'n/a' });
  }
  return out;
}
/** The simulated ERP's item master: the sample items, in its own field names. */
export function simErpItems(): ExternalRecord[] {
  const rows = sampleProductRows({});
  const head = rows[0].map((h) => (h === 'SKU' ? 'Material' : h === 'Description' ? 'Material description' : h));
  return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}
export const SIM_ERP: Connector = {
  id: 'sim-erp',
  name: 'Simulated ERP',
  kind: 'ERP',
  reads: ['orders', 'items'],
  writes: ['delivery confirmations', 'freight invoices'],
  simulated: true,
  async fetch(entity, { now, attempt, run, shipper }) {
    // every fourth run times out once, so the log shows a retry
    if (attempt === 1 && run % 4 === 3) throw new Error('The ERP did not answer in time.');
    return entity === 'orders' ? simErpOrders(now, shipper) : simErpItems();
  },
};
/** The connectors this build offers: the simulated ERP where sample data is allowed. Real ones come with their server providers. */
export const connectorsFor = (canSimulate: boolean): Connector[] => (canSimulate ? [SIM_ERP] : []);

// ---------- mapping ----------
export const fieldsOf = (entity: ConnectorEntity) => SHEET_KINDS[ENTITY_SHEET[entity]].fields;
export const recordFields = (records: ExternalRecord[]) => [...new Set(records.flatMap((r) => Object.keys(r)))];
/** The OS's first guess at a mapping from the connector's field names, as for a spreadsheet. */
export const guessConnectionMapping = (records: ExternalRecord[], entity: ConnectorEntity): SheetMapping => guessMapping(recordFields(records), ENTITY_SHEET[entity]);
export function mappingErrors(m: SheetMapping, entity: ConnectorEntity, fields: string[]): string[] {
  const errs: string[] = [];
  for (const f of fieldsOf(entity)) {
    if (f.required && !m[f.key]) errs.push(`${f.label} is not mapped`);
    if (m[f.key] && !fields.includes(m[f.key])) errs.push(`${f.label} is mapped to "${m[f.key]}", which the connector does not send`);
  }
  return errs;
}
export function connectionErrors(c: Connection): string[] {
  const e: string[] = [];
  if (!/^[a-z0-9-]{1,40}$/.test(c.id)) e.push('The connection id is not valid.');
  if (!c.name.trim() || c.name.length > 80) e.push('Give the connection a name of at most 80 characters.');
  if (c.entity !== 'orders' && c.entity !== 'items') e.push('A connection reads orders or items.');
  if (c.dateStyle != null && c.dateStyle !== 'dmy' && c.dateStyle !== 'mdy') e.push('Choose day first or month first for dates.');
  if (c.placeAliases != null && (typeof c.placeAliases !== 'object' || Array.isArray(c.placeAliases) || Object.entries(c.placeAliases).length > 100 || Object.entries(c.placeAliases).some(([raw, id]) => !raw.trim() || raw.length > 160 || typeof id !== 'string' || !LOC[id]))) e.push('A saved place alias must name a known place.');
  if (Object.keys(c.mapping).length > 40 || Object.values(c.mapping).some((v) => typeof v !== 'string' || v.length > 80)) e.push('The mapping is not valid.');
  return e;
}
export const connectionId = (connectorId: string, entity: ConnectorEntity, name: string) => `${connectorId}-${entity}-${hash(name.trim().toLowerCase()).slice(0, 6)}`.toLowerCase().replace(/[^a-z0-9-]/g, '');

// ---------- a sync ----------
/** How each field's dates read, where the values settle it; one that fits both day first and month first is left out. */
export function dateOrders(records: ExternalRecord[]): Record<string, DateOrder> {
  const out: Record<string, DateOrder> = {};
  for (const f of recordFields(records)) {
    const vals = records.map((r) => (r[f] ?? '').trim()).filter(Boolean);
    const iso = vals.filter((v) => /^\d{4}-\d{1,2}-\d{1,2}(\D|$)/.test(v)).length;
    const parts = vals.map((v) => /^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}(\D|$)/.exec(v)).filter((m) => m != null);
    // nine in ten must be dates: an item code can look like one
    if (vals.length && iso >= vals.length * 0.9) out[f] = 'iso';
    else if (vals.length && parts.length >= vals.length * 0.9) {
      const dmy = parts.some((m) => +m[1] > 12);
      const mdy = parts.some((m) => +m[2] > 12);
      if (dmy !== mdy) out[f] = dmy ? 'dmy' : 'mdy';
    }
  }
  return out;
}
const toRows = (records: ExternalRecord[]): string[][] => {
  const head = recordFields(records);
  return [head, ...records.map((r) => head.map((h) => r[h] ?? ''))];
};
/** Records, not reasons: one record can be refused for two reasons. */
const rowsIn = (errors: { row: number }[]) => new Set(errors.map((e) => e.row)).size;
export interface SyncResult {
  run: SyncRun;
  orders: Order[];
  products: Product[];
}
/** Read the records through the mapping, as the spreadsheet import would. Writes nothing: the caller writes `orders` or `products` (not on a test run) and logs `run`. */
export function readRecords(c: Connection, records: ExternalRecord[], ctx: { orders: { has: (id: string) => boolean }; master: Pick<ProductMaster, 'items' | 'categories'> }, test: boolean, attempts = 1): SyncResult {
  const dates = dateOrders(records);
  const base = { connectionId: c.id, entity: c.entity, test, fetched: records.length, attempts, ...(records.length ? { columns: recordFields(records) } : {}), ...(Object.keys(dates).length ? { dates } : {}) };
  const bad = mappingErrors(c.mapping, c.entity, recordFields(records));
  if (records.length && bad.length) return { run: { ...base, taken: 0, already: 0, refused: [{ row: 1, msg: bad.join('; ') }], refusedCount: records.length }, orders: [], products: [] };
  const fixed = c.entity === 'orders' && c.placeAliases ? records.map(r => {
    const next = { ...r };
    for (const key of ['origin', 'destination']) {
      const field = c.mapping[key], value = field && r[field], id = value && c.placeAliases?.[value.trim().toLowerCase()];
      if (field && id && LOC[id]) next[field] = id;
    }
    return next;
  }) : records;
  const rows = toRows(fixed);
  const refOf = (row: number) => {
    const r = records[row - 2];
    const f = c.mapping[c.entity === 'orders' ? 'po' : 'sku'];
    return r && f ? r[f] : undefined;
  };
  const refusedOf = (errors: RowError[]) => errors.map((e) => ({ row: e.row, ref: refOf(e.row), msg: e.msg }));
  if (c.entity === 'orders') {
    const r = readOrders(rows, c.mapping, ctx.orders, c.dateStyle);
    const already = r.errors.filter((e) => / already exists$/.test(e.msg));
    const refused = refusedOf(r.errors.filter((e) => !/ already exists$/.test(e.msg)));
    return { run: { ...base, taken: r.orders.length, already: already.length, refused: refused.slice(0, MAX_REFUSED_LOGGED), refusedCount: rowsIn(refused) }, orders: r.orders, products: [] };
  }
  const r = readProducts(rows, c.mapping, ctx.master);
  return { run: { ...base, taken: r.products.length, already: r.counts.unchanged, refused: refusedOf(r.errors).slice(0, MAX_REFUSED_LOGGED), refusedCount: rowsIn(r.errors) }, orders: [], products: r.products };
}
/** Fetch with retries: up to MAX_ATTEMPTS, waiting a little longer each time. A connection that is paused is not fetched. */
export async function fetchWithRetry(con: Connector, c: Connection, ctx: { now: number; run: number; shipper?: ShipperPlanning }, wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))): Promise<{ records: ExternalRecord[]; attempts: number; error?: string }> {
  if (c.paused) return { records: [], attempts: 0, error: 'The connection is paused.' };
  let last = '';
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      return { records: await con.fetch(c.entity, { now: ctx.now, attempt, run: ctx.run, shipper: ctx.shipper }), attempts: attempt };
    } catch (x) {
      last = (x as Error).message || 'The connector failed.';
      if (attempt < MAX_ATTEMPTS) await wait(250 * attempt);
    }
  }
  return { records: [], attempts: MAX_ATTEMPTS, error: last };
}

// ---------- projections ----------
type Ev = { type: string; recordedAt: number; actor: string };
export function projectConnections(events: readonly Ev[]): Map<string, Connection & { by: string; at: number }> {
  const m = new Map<string, Connection & { by: string; at: number }>();
  for (const e0 of events) {
    if (e0.type !== 'CONNECTION_SET') continue;
    const c = (e0 as unknown as { connection?: Connection }).connection;
    if (!c || connectionErrors(c).length) continue;
    m.set(c.id, { ...c, by: e0.actor, at: e0.recordedAt });
  }
  return m;
}
export function syncLog(events: readonly Ev[], connectionId?: string): (SyncRun & { at: number; by: string })[] {
  const out: (SyncRun & { at: number; by: string })[] = [];
  for (const e0 of events) {
    if (e0.type !== 'CONNECTOR_SYNCED') continue;
    const r = e0 as unknown as SyncRun;
    if (connectionId && r.connectionId !== connectionId) continue;
    out.push({ ...r, refused: Array.isArray(r.refused) ? r.refused : [], at: e0.recordedAt, by: e0.actor });
  }
  return out.sort((a, b) => b.at - a.at);
}
/** The queues a Connectors sync log can be filtered to (#1922): needs attention is a
 *  failed run or one with records refused, in the same error, refused and test facts
 *  each row already states. Filtering changes only what is shown. */
export type SyncQueue = 'attention' | 'failed' | 'refused' | 'test' | 'real' | 'all';
export function filterSyncRuns<T extends Pick<SyncRun, 'error' | 'refused' | 'refusedCount' | 'test'>>(rows: readonly T[], queue: SyncQueue): T[] {
  const refused = (x: T) => (x.refusedCount ?? x.refused.length) > 0;
  if (queue === 'all') return [...rows];
  if (queue === 'attention') return rows.filter((x) => !!x.error || refused(x));
  if (queue === 'failed') return rows.filter((x) => !!x.error);
  if (queue === 'refused') return rows.filter(refused);
  return rows.filter((x) => x.test === (queue === 'test'));
}
export const runText = (r: SyncRun) =>
  r.error && !r.fetched
    ? `Failed after ${r.attempts} attempt${r.attempts === 1 ? '' : 's'}: ${r.error}`
    : `${r.test ? 'Test run: ' : ''}${r.fetched} record${r.fetched === 1 ? '' : 's'} read, ${r.taken} ${r.test ? 'would be ' : ''}taken, ${r.already} already in, ${r.refused.length} refused${r.attempts > 1 ? `, after ${r.attempts} attempts` : ''}`;
export const syncKey = (connectionId: string, at: number) => `sync:${connectionId}:${at}`;
