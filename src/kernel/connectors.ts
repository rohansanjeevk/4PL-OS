// Connector framework for ERP / TMS / WMS systems (#550): one seam every integration plugs into.
//
// A provider declares what it reads (orders, shipments, items, invoices, statuses) and what it writes
// (bookings, milestones, invoices, proof of delivery). A connection is one team's use of a provider: its
// field mapping, its schedule or webhook choice, a pause switch and the *name* of its server-side
// credential. Connections, mappings and every sync are events (CONNECTOR_CONNECTION_SET,
// CONNECTOR_SYNCED), projected like everything else; there is no connector table.
//
// Secrets never reach the browser (rule: providers run server-side). A live provider's `fetch`/`push`
// run in the scheduled worker with a credential held there; the page only ever sees the credential's
// name (`credentialRef`). The providers registered in `sources.connectors` today are simulated (a fake
// ERP and a fake TMS) and run only in the sandbox, like every other sample generator (rule 6). A live
// provider is registered by the server, never by the page, and needs the credential store and scheduler
// that are the follow-up to this slice; the seam below is the shape it plugs into.
//
// A sync turns external records into the OS's own events (ORDER_CREATED, PRODUCT_SET, MILESTONE) through
// the saved field mapping. Event ids are deterministic in the connection, the record's external id and
// the mapped content, so a repeat sync writes nothing twice: records already in the log count as
// unchanged and are not written again. A record that cannot be mapped or checked is refused and listed
// with its reasons in the sync log; nothing is guessed (rule 7). Read kinds with no OS mapper yet
// (shipments, invoices) are declared by providers and refused record by record until a mapper exists.
import { D, evtId, hash } from './ids';
import { clientByText, type Order, type OrderLine } from './orders';
import { cleanProduct, productErrors, projectProducts, sameProduct, type Product } from './product';
import { CLIENT, LOC, LOCATIONS } from './ref';
import type { KernelEvent, MilestoneCode } from './types';

export type ConnectorKind = 'erp' | 'tms' | 'wms';
export type ReadKind = 'orders' | 'shipments' | 'items' | 'invoices' | 'statuses';
export type WriteKind = 'bookings' | 'milestones' | 'invoices' | 'pod';
export const READ_LABEL: Record<ReadKind, string> = { orders: 'Orders', shipments: 'Shipments', items: 'Items', invoices: 'Invoices', statuses: 'Statuses' };
export const WRITE_LABEL: Record<WriteKind, string> = { bookings: 'Bookings', milestones: 'Milestones', invoices: 'Invoices', pod: 'Proof of delivery' };
/** Read kinds the framework can map into the OS today; the rest are refused, never guessed. */
export const MAPPED_READS: ReadKind[] = ['orders', 'items', 'statuses'];

/** The OS fields a mapping can fill, per read kind. Every one must be mapped before a record is accepted. */
export const OS_FIELDS: Partial<Record<ReadKind, { key: string; label: string; optional?: boolean }[]>> = {
  orders: [
    { key: 'ref', label: 'Order reference' },
    { key: 'client', label: 'Client' },
    { key: 'origin', label: 'Origin place' },
    { key: 'destination', label: 'Destination place' },
    { key: 'readyAt', label: 'Ready date' },
    { key: 'requiredAt', label: 'Required date' },
    { key: 'incoterm', label: 'Incoterm' },
    { key: 'sku', label: 'Line item (SKU)' },
    { key: 'description', label: 'Line description', optional: true },
    { key: 'qty', label: 'Line quantity' },
    { key: 'weightKg', label: 'Line weight (kg)' },
    { key: 'volumeCbm', label: 'Line volume (cbm)' },
  ],
  items: [
    { key: 'sku', label: 'SKU' },
    { key: 'client', label: 'Client', optional: true },
    { key: 'description', label: 'Description', optional: true },
    { key: 'category', label: 'Type of goods', optional: true },
    { key: 'pack', label: 'Package type', optional: true },
    { key: 'l', label: 'Length (m)', optional: true },
    { key: 'w', label: 'Width (m)', optional: true },
    { key: 'h', label: 'Height (m)', optional: true },
    { key: 'grossKg', label: 'Gross weight per package (kg)', optional: true },
    { key: 'unitsPer', label: 'Units per package', optional: true },
    { key: 'maxStack', label: 'Stack height', optional: true },
  ],
  statuses: [
    { key: 'shipmentRef', label: 'Shipment reference' },
    { key: 'code', label: 'Milestone code' },
    { key: 'at', label: 'Time' },
    { key: 'location', label: 'Place' },
  ],
};

/** OS field -> the external system's field name, per read kind. */
export type ConnectorMapping = Partial<Record<ReadKind, Record<string, string>>>;

export type Schedule = 'manual' | 'hourly' | 'daily' | 'webhook';
export interface Connection {
  id: string;
  providerId: string;
  name: string;
  paused: boolean;
  schedule: Schedule;
  /** the name of the credential held server-side; the secret itself never reaches the browser or the log */
  credentialRef?: string;
  mapping: ConnectorMapping;
  removed?: boolean;
}

export interface RefusedRecord {
  read: ReadKind;
  externalId: string;
  reasons: string[];
}
export interface SyncRecord {
  id: string;
  connectionId: string;
  providerId: string;
  at: number;
  by: string;
  trigger: 'manual' | 'schedule' | 'webhook' | 'test';
  simulated: boolean;
  counts: { read: number; written: number; unchanged: number; refused: number };
  written: { read: ReadKind; externalId: string; eventId: string }[];
  refused: RefusedRecord[];
  /** fetch attempts that failed before this sync succeeded (0 when the first attempt worked) */
  retries: number;
  error?: string;
}

export type ConnectorEvent =
  | { type: 'CONNECTOR_CONNECTION_SET'; connection: Connection }
  | { type: 'CONNECTOR_SYNCED'; sync: SyncRecord };

/**
 * One external system behind the seam. `fetch` and `push` are where a live provider talks to its system;
 * they run server-side (the scheduled worker) with the connection's credential, never in the page.
 * Simulated providers answer from fixed sample records and run only in the sandbox.
 */
export interface ConnectorProvider {
  id: string;
  kind: ConnectorKind;
  label: string;
  simulated: boolean;
  reads: ReadKind[];
  writes: WriteKind[];
  /** the external field names each read returns, for the mapping screen */
  fields: Partial<Record<ReadKind, string[]>>;
  /** the mapping a new connection starts from */
  defaultMapping: ConnectorMapping;
  /** sample records for a test run, before anything goes live */
  sample(read: ReadKind, now: number): Record<string, unknown>[];
  fetch(read: ReadKind, ctx: { connection: Connection; since: number | null; now: number }): Promise<Record<string, unknown>[]>;
  push?(write: WriteKind, payload: unknown, ctx: { connection: Connection; now: number }): Promise<{ ref: string }>;
}

// ---------- connection checks ----------
const READ_KINDS: ReadKind[] = ['orders', 'shipments', 'items', 'invoices', 'statuses'];
export function connectionErrors(c: Connection, providers: readonly ConnectorProvider[]): string[] {
  const e: string[] = [];
  if (!c || typeof c.id !== 'string' || !/^[a-z0-9][a-z0-9-]{2,60}$/.test(c.id)) e.push('A connection needs an id of lower-case letters, digits and dashes.');
  if (!c?.name?.trim() || c.name.length > 80) e.push('A connection needs a name of up to 80 characters.');
  const p = providers.find((x) => x.id === c?.providerId);
  if (!p) e.push(`Provider "${c?.providerId}" is not registered.`);
  if (!['manual', 'hourly', 'daily', 'webhook'].includes(c?.schedule)) e.push('Choose how it syncs: by hand, hourly, daily or by webhook.');
  // a credential reference is a name, never a secret: refuse anything that looks like a key or a password
  if (c?.credentialRef != null && c.credentialRef !== '' && (!/^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$/.test(c.credentialRef) || /^(sk-|ghp_|github_pat_|AKIA|xox[baprs]-|Bearer)/.test(c.credentialRef)))
    e.push('The credential reference is the name of the secret held on the server (letters, digits, dots, dashes), never the secret itself.');
  for (const [read, map] of Object.entries(c?.mapping ?? {}) as [ReadKind, Record<string, string>][]) {
    if (!READ_KINDS.includes(read)) {
      e.push(`"${read}" is not a kind of record a connector reads.`);
      continue;
    }
    const known = new Set((OS_FIELDS[read] ?? []).map((f) => f.key));
    const seen = new Map<string, string>();
    for (const [os, ext] of Object.entries(map ?? {})) {
      if (!known.has(os)) e.push(`${READ_LABEL[read]}: "${os}" is not an OS field.`);
      if (typeof ext !== 'string' || !ext.trim()) e.push(`${READ_LABEL[read]}: the mapping for ${os} names no external field.`);
      else if (seen.has(ext)) e.push(`${READ_LABEL[read]}: external field "${ext}" is mapped to both ${seen.get(ext)} and ${os}.`);
      else seen.set(ext, os);
    }
  }
  return e;
}

/** Drops anything a connection may not carry, so a stored connection is always the shape above. */
export function cleanConnection(c: Connection): Connection {
  const mapping: ConnectorMapping = {};
  for (const read of READ_KINDS) {
    const m = c.mapping?.[read];
    if (m && typeof m === 'object') mapping[read] = Object.fromEntries(Object.entries(m).filter(([, v]) => typeof v === 'string' && v.trim()).map(([k, v]) => [k, v.trim()]));
  }
  return {
    id: c.id,
    providerId: c.providerId,
    name: c.name.trim().slice(0, 80),
    paused: c.paused === true,
    schedule: c.schedule,
    ...(c.credentialRef?.trim() ? { credentialRef: c.credentialRef.trim() } : {}),
    mapping,
    ...(c.removed ? { removed: true } : {}),
  };
}

// ---------- projection ----------
export interface ConnectorState {
  connections: Map<string, Connection>;
  /** every sync, newest first */
  syncs: SyncRecord[];
  lastSync: Map<string, SyncRecord>;
}
export function projectConnectors(events: readonly KernelEvent[], providers: readonly ConnectorProvider[]): ConnectorState {
  const connections = new Map<string, Connection>();
  const syncs: SyncRecord[] = [];
  const list = [...events]
    .filter((e) => e.type === 'CONNECTOR_CONNECTION_SET' || e.type === 'CONNECTOR_SYNCED')
    .sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1));
  for (const e of list) {
    if (e.type === 'CONNECTOR_CONNECTION_SET') {
      const c = (e as Extract<KernelEvent, { type: 'CONNECTOR_CONNECTION_SET' }>).connection;
      if (!c || connectionErrors(c, providers).length) continue;
      if (c.removed) connections.delete(c.id);
      else connections.set(c.id, cleanConnection(c));
    } else {
      const s = (e as Extract<KernelEvent, { type: 'CONNECTOR_SYNCED' }>).sync;
      if (s && typeof s.id === 'string' && typeof s.connectionId === 'string' && s.counts) syncs.push(s);
    }
  }
  syncs.sort((a, b) => b.at - a.at);
  const lastSync = new Map<string, SyncRecord>();
  for (const s of syncs) if (!lastSync.has(s.connectionId)) lastSync.set(s.connectionId, s);
  return { connections, syncs, lastSync };
}

// ---------- mapping one record ----------
const text = (v: unknown): string => (v == null ? '' : String(v).trim());
const num = (v: unknown): number => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v.replace(/,/g, '')) : NaN);
const when = (v: unknown): number => (typeof v === 'number' ? v : typeof v === 'string' ? Date.parse(v) : NaN);
const canon = (x: unknown): string => JSON.stringify(x, (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as object).sort(([a], [b]) => a.localeCompare(b))) : v));
const placeByText = (t: string) => LOC[t.toUpperCase()]?.id ?? LOCATIONS.find((l) => l.code.toLowerCase() === t.toLowerCase() || l.name.toLowerCase() === t.toLowerCase())?.id;

interface Candidate {
  read: ReadKind;
  externalId: string;
  /** the event payload, without its base fields */
  payload: Record<string, unknown>;
  aggregateId: string;
  shipmentId: string;
  /** content the deterministic id is made from */
  content: unknown;
  /** already in the log in this exact form, by a check the id alone cannot make */
  already?: boolean;
}
type Mapped = { ok: Candidate } | { refused: RefusedRecord };

function field(record: Record<string, unknown>, map: Record<string, string>, os: string): unknown {
  const ext = map[os];
  return ext ? record[ext] : undefined;
}
function unmapped(read: ReadKind, map: Record<string, string>): string[] {
  return (OS_FIELDS[read] ?? []).filter((f) => !f.optional && !map[f.key]).map((f) => `${f.label.toLowerCase()} is not mapped`);
}

function mapOrders(connection: Connection, records: Record<string, unknown>[], existing: readonly KernelEvent[]): Mapped[] {
  const map = connection.mapping.orders ?? {};
  const missing = unmapped('orders', map);
  const groups = new Map<string, Record<string, unknown>[]>();
  const out: Mapped[] = [];
  for (const r of records) {
    const ref = text(field(r, map, 'ref'));
    if (!ref) {
      out.push({ refused: { read: 'orders', externalId: '(no reference)', reasons: missing.length ? missing : ['the order reference is empty'] } });
      continue;
    }
    groups.set(ref, [...(groups.get(ref) ?? []), r]);
  }
  const planned = new Set<string>();
  const cancelled = new Set<string>();
  for (const e of existing) {
    if (e.type === 'LOAD_PLANNED') for (const id of (e as Extract<KernelEvent, { type: 'LOAD_PLANNED' }>).load?.orderIds ?? []) planned.add(id);
    if (e.type === 'ORDER_CANCELLED') cancelled.add((e as Extract<KernelEvent, { type: 'ORDER_CANCELLED' }>).orderId);
  }
  for (const [ref, rows] of groups) {
    const reasons = [...missing];
    const head = (os: string) => text(field(rows[0], map, os));
    for (const os of ['client', 'origin', 'destination', 'incoterm'])
      if (rows.some((r) => text(field(r, map, os)) !== head(os))) reasons.push(`rows for ${ref} disagree on ${os}`);
    const clientId = head('client') ? (CLIENT[head('client').toUpperCase()]?.id ?? clientByText(head('client'))) : undefined;
    if (head('client') && !clientId) reasons.push(`client "${head('client')}" is not on file`);
    const origin = head('origin') ? placeByText(head('origin')) : undefined;
    if (head('origin') && !origin) reasons.push(`origin "${head('origin')}" is not a place on file`);
    const destination = head('destination') ? placeByText(head('destination')) : undefined;
    if (head('destination') && !destination) reasons.push(`destination "${head('destination')}" is not a place on file`);
    const readyAt = when(field(rows[0], map, 'readyAt'));
    const requiredAt = when(field(rows[0], map, 'requiredAt'));
    if (map.readyAt && !Number.isFinite(readyAt)) reasons.push(`ready date "${text(field(rows[0], map, 'readyAt'))}" cannot be read`);
    if (map.requiredAt && !Number.isFinite(requiredAt)) reasons.push(`required date "${text(field(rows[0], map, 'requiredAt'))}" cannot be read`);
    if (Number.isFinite(readyAt) && Number.isFinite(requiredAt) && requiredAt < readyAt) reasons.push('the required date is before the ready date');
    if (map.incoterm && !head('incoterm')) reasons.push('the incoterm is empty');
    const lines: OrderLine[] = [];
    rows.forEach((r, i) => {
      const sku = text(field(r, map, 'sku'));
      const qty = num(field(r, map, 'qty'));
      const weightKg = num(field(r, map, 'weightKg'));
      const volumeCbm = num(field(r, map, 'volumeCbm'));
      if (map.sku && !sku) reasons.push(`line ${i + 1}: the item (SKU) is empty`);
      if (map.qty && !(Number.isInteger(qty) && qty > 0)) reasons.push(`line ${i + 1}: quantity "${text(field(r, map, 'qty'))}" is not a whole number above zero`);
      if (map.weightKg && !(weightKg > 0)) reasons.push(`line ${i + 1}: weight "${text(field(r, map, 'weightKg'))}" is not above zero kg`);
      if (map.volumeCbm && !(volumeCbm > 0)) reasons.push(`line ${i + 1}: volume "${text(field(r, map, 'volumeCbm'))}" is not above zero cbm`);
      lines.push({ sku, description: text(field(r, map, 'description')), qty, weightKg, volumeCbm });
    });
    const id = `OC${hash(`${connection.id}:${ref}`).slice(0, 9).toUpperCase()}`;
    if (!reasons.length && cancelled.has(id)) reasons.push('this order was cancelled in the OS; a sync does not bring it back');
    if (reasons.length) {
      out.push({ refused: { read: 'orders', externalId: ref, reasons: [...new Set(reasons)] } });
      continue;
    }
    const order: Order = {
      id,
      ref,
      clientId: clientId!,
      origin: origin!,
      destination: destination!,
      readyAt,
      requiredAt,
      incoterm: head('incoterm').toUpperCase(),
      lines,
      weightKg: lines.reduce((a, l) => a + l.weightKg, 0),
      volumeCbm: +lines.reduce((a, l) => a + l.volumeCbm, 0).toFixed(3),
    };
    // a changed order already planned into a load is refused, not silently replanned
    const prior = [...existing].reverse().find((e) => e.type === 'ORDER_CREATED' && (e as Extract<KernelEvent, { type: 'ORDER_CREATED' }>).order?.id === id) as Extract<KernelEvent, { type: 'ORDER_CREATED' }> | undefined;
    if (prior && canon(prior.order) !== canon(order) && planned.has(id)) {
      out.push({ refused: { read: 'orders', externalId: ref, reasons: ['the order changed in the source but is already planned into a load; the change is not applied'] } });
      continue;
    }
    out.push({ ok: { read: 'orders', externalId: ref, payload: { type: 'ORDER_CREATED', order }, aggregateId: id, shipmentId: id, content: order } });
  }
  return out;
}

function mapItems(connection: Connection, records: Record<string, unknown>[], existing: readonly KernelEvent[]): Mapped[] {
  const map = connection.mapping.items ?? {};
  const missing = unmapped('items', map);
  const master = projectProducts([...existing] as { type: string }[]);
  return records.map((r) => {
    const sku = text(field(r, map, 'sku'));
    const reasons = [...missing];
    if (map.sku && !sku) reasons.push('the SKU is empty');
    const p: Product = { sku };
    if (text(field(r, map, 'client'))) p.clientId = text(field(r, map, 'client')).toUpperCase();
    if (text(field(r, map, 'description'))) p.description = text(field(r, map, 'description'));
    if (text(field(r, map, 'category'))) p.category = text(field(r, map, 'category'));
    if (text(field(r, map, 'pack'))) p.pack = text(field(r, map, 'pack')).toLowerCase() as Product['pack'];
    for (const k of ['l', 'w', 'h', 'grossKg', 'unitsPer', 'maxStack'] as const) {
      const raw = field(r, map, k);
      if (raw == null || text(raw) === '') continue;
      const v = num(raw);
      if (!Number.isFinite(v)) reasons.push(`${k} "${text(raw)}" is not a number`);
      else p[k] = v;
    }
    const clean = cleanProduct(p);
    if (!reasons.length) reasons.push(...productErrors(clean, master.categories));
    if (reasons.length) return { refused: { read: 'items', externalId: sku || '(no SKU)', reasons: [...new Set(reasons)] } };
    const prior = master.items.get(sku);
    return {
      ok: {
        read: 'items' as const,
        externalId: sku,
        payload: { type: 'PRODUCT_SET', product: clean, via: `Connector: ${connection.name}` },
        aggregateId: `_connector:${connection.id}`,
        shipmentId: '_connector',
        content: clean,
        already: !!prior && sameProduct(prior, clean),
      },
    };
  });
}

const MILESTONES: MilestoneCode[] = ['BOOKED', 'PICKED_UP', 'RECEIVED', 'LOADED', 'DEPARTED', 'ARRIVED', 'DISCHARGED', 'CUSTOMS_CLEARED', 'AVAILABLE', 'DELIVERED', 'WH_IN', 'WH_OUT'];
function mapStatuses(connection: Connection, records: Record<string, unknown>[], existing: readonly KernelEvent[]): Mapped[] {
  const map = connection.mapping.statuses ?? {};
  const missing = unmapped('statuses', map);
  const byRef = new Map<string, Extract<KernelEvent, { type: 'SHIPMENT_CREATED' }>>();
  for (const e of existing) if (e.type === 'SHIPMENT_CREATED') byRef.set((e as Extract<KernelEvent, { type: 'SHIPMENT_CREATED' }>).plan.ref, e as Extract<KernelEvent, { type: 'SHIPMENT_CREATED' }>);
  return records.map((r) => {
    const ref = text(field(r, map, 'shipmentRef'));
    const reasons = [...missing];
    const ship = ref ? byRef.get(ref) : undefined;
    if (map.shipmentRef && !ref) reasons.push('the shipment reference is empty');
    else if (ref && !ship) reasons.push(`shipment "${ref}" is not in the OS`);
    const code = text(field(r, map, 'code')).toUpperCase() as MilestoneCode;
    if (map.code && !MILESTONES.includes(code)) reasons.push(`milestone code "${text(field(r, map, 'code'))}" is not one the OS knows`);
    const at = when(field(r, map, 'at'));
    if (map.at && !Number.isFinite(at)) reasons.push(`time "${text(field(r, map, 'at'))}" cannot be read`);
    const locationId = text(field(r, map, 'location')) ? placeByText(text(field(r, map, 'location'))) : undefined;
    if (map.location && text(field(r, map, 'location')) && !locationId) reasons.push(`place "${text(field(r, map, 'location'))}" is not on file`);
    if (map.location && !text(field(r, map, 'location'))) reasons.push('the place is empty');
    const legs = ship ? ship.plan.legs.filter((l) => l.milestones.some((m) => m.code === code)) : [];
    if (ship && MILESTONES.includes(code) && legs.length !== 1) reasons.push(legs.length ? `${code} appears on ${legs.length} legs of ${ref}; which leg is not guessed` : `${ref} has no ${code} step in its plan`);
    if (reasons.length || !ship) return { refused: { read: 'statuses', externalId: ref || '(no reference)', reasons: [...new Set(reasons)] } };
    const legSeq = legs[0].seq;
    const prior = existing.find(
      (e) => e.type === 'MILESTONE' && e.shipmentId === ship.shipmentId && (e as Extract<KernelEvent, { type: 'MILESTONE' }>).code === code && (e as Extract<KernelEvent, { type: 'MILESTONE' }>).legSeq === legSeq && (e as Extract<KernelEvent, { type: 'MILESTONE' }>).classifier === 'ACT',
    ) as Extract<KernelEvent, { type: 'MILESTONE' }> | undefined;
    if (prior && prior.at !== at)
      return { refused: { read: 'statuses', externalId: ref, reasons: [`${code} was already recorded at a different time; the conflicting time is not applied`] } };
    return {
      ok: {
        read: 'statuses' as const,
        externalId: `${ref}:${code}`,
        payload: { type: 'MILESTONE', classifier: 'ACT', code, legSeq, at, locationId: locationId! },
        aggregateId: ship.shipmentId,
        shipmentId: ship.shipmentId,
        content: { shipmentId: ship.shipmentId, code, legSeq, at, locationId },
        already: !!prior,
      },
    };
  });
}

// ---------- planning a sync ----------
export interface SyncPlan {
  /** the data events to write (never the sync record itself; the caller adds it) */
  events: KernelEvent[];
  sync: SyncRecord;
}
/**
 * Turns fetched records into events plus the sync-log record. Pure: the same connection, records and log
 * always plan the same events with the same ids, so writing a plan twice writes nothing twice. A test
 * run is this plan shown and not written.
 */
export function planSync(args: {
  connection: Connection;
  provider: ConnectorProvider;
  records: Partial<Record<ReadKind, Record<string, unknown>[]>>;
  existing: readonly KernelEvent[];
  now: number;
  by: string;
  trigger: SyncRecord['trigger'];
  retries?: number;
}): SyncPlan {
  const { connection, provider, records, existing, now, by, trigger } = args;
  const knownIds = new Set(existing.map((e) => e.id));
  const events: KernelEvent[] = [];
  const written: SyncRecord['written'] = [];
  const refused: RefusedRecord[] = [];
  let read = 0;
  let unchanged = 0;
  for (const kind of provider.reads) {
    const rows = records[kind] ?? [];
    // order rows group by reference, so orders read counts orders, not rows
    read += kind === 'orders' ? new Set(rows.map((r, i) => text(r[connection.mapping.orders?.ref ?? '']) || `row${i}`)).size : rows.length;
    if (!MAPPED_READS.includes(kind)) {
      for (const r of rows) refused.push({ read: kind, externalId: text(r.ref ?? r.id ?? r.number) || '(record)', reasons: [`${READ_LABEL[kind].toLowerCase()} are declared by this connector but are not mapped into the OS yet`] });
      continue;
    }
    const mapped = kind === 'orders' ? mapOrders(connection, rows, existing) : kind === 'items' ? mapItems(connection, rows, existing) : mapStatuses(connection, rows, existing);
    for (const m of mapped) {
      if ('refused' in m) {
        refused.push(m.refused);
        continue;
      }
      const c = m.ok;
      const id = evtId('connector', connection.id, c.read, c.externalId, hash(canon(c.content)));
      if (c.already || knownIds.has(id)) {
        unchanged++;
        continue;
      }
      knownIds.add(id);
      events.push({
        ...c.payload,
        id,
        aggregateId: c.aggregateId,
        shipmentId: c.shipmentId,
        occurredAt: now,
        recordedAt: now,
        source: provider.simulated ? 'sim' : 'edi',
        actor: by,
      } as KernelEvent);
      written.push({ read: c.read, externalId: c.externalId, eventId: id });
    }
  }
  const sync: SyncRecord = {
    id: `sync_${hash(`${connection.id}:${now}:${trigger}`)}`,
    connectionId: connection.id,
    providerId: provider.id,
    at: now,
    by,
    trigger,
    simulated: provider.simulated,
    counts: { read, written: written.length, unchanged, refused: refused.length },
    written: written.slice(0, 200),
    refused: refused.slice(0, 200),
    retries: args.retries ?? 0,
  };
  return { events, sync };
}

/** The sync-log event for a plan, with a deterministic id per sync. */
export function syncEvent(plan: SyncPlan, connection: Connection, provider: ConnectorProvider): KernelEvent {
  return {
    type: 'CONNECTOR_SYNCED',
    sync: plan.sync,
    id: evtId('connector', connection.id, 'sync', plan.sync.id),
    aggregateId: `_connector:${connection.id}`,
    shipmentId: '_connector',
    occurredAt: plan.sync.at,
    recordedAt: plan.sync.at,
    source: provider.simulated ? 'sim' : 'edi',
    actor: plan.sync.by,
  } as KernelEvent;
}

/**
 * Fetches every declared read (retrying a failed fetch, up to three attempts) and plans the sync.
 * Refuses a paused connection. The caller writes `plan.events` plus `syncEvent(plan, …)`.
 */
export async function runSync(args: {
  connection: Connection;
  provider: ConnectorProvider;
  existing: readonly KernelEvent[];
  now: number;
  by: string;
  trigger: SyncRecord['trigger'];
  since?: number | null;
}): Promise<SyncPlan> {
  const { connection, provider } = args;
  if (connection.paused) throw new Error(`"${connection.name}" is paused. Resume it before syncing.`);
  const records: Partial<Record<ReadKind, Record<string, unknown>[]>> = {};
  let retries = 0;
  for (const kind of provider.reads) {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        records[kind] = await provider.fetch(kind, { connection, since: args.since ?? null, now: args.now });
        lastErr = undefined;
        break;
      } catch (e) {
        lastErr = e;
        retries++;
      }
    }
    if (lastErr) throw new Error(`Reading ${READ_LABEL[kind].toLowerCase()} from ${provider.label} failed after 3 attempts: ${(lastErr as { message?: string })?.message ?? String(lastErr)}`);
  }
  return planSync({ ...args, records, retries });
}

// ---------- simulated providers (sandbox only) ----------
const dayStart = (now: number) => Math.floor(now / D) * D;
const iso = (t: number) => new Date(t).toISOString();

const ERP_ORDER_FIELDS = ['salesOrder', 'customer', 'shipFrom', 'shipTo', 'readyDate', 'needByDate', 'incoterms', 'material', 'materialDesc', 'quantity', 'grossWeightKg', 'volumeCbm'];
const ERP_ITEM_FIELDS = ['material', 'customer', 'description', 'goodsType', 'packType', 'lengthM', 'widthM', 'heightM', 'grossKg', 'unitsPerPack', 'stackHeight'];
function erpOrders(now: number): Record<string, unknown>[] {
  const d0 = dayStart(now);
  return [
    { salesOrder: 'SO-1001', customer: 'Kestrel Home Appliances', shipFrom: 'PNQ', shipTo: 'INNSA', readyDate: iso(d0 + 2 * D), needByDate: iso(d0 + 9 * D), incoterms: 'FOB', material: 'ERP-TV-55', materialDesc: 'Television 55 in', quantity: 240, grossWeightKg: 4320, volumeCbm: 31.7 },
    { salesOrder: 'SO-1001', customer: 'Kestrel Home Appliances', shipFrom: 'PNQ', shipTo: 'INNSA', readyDate: iso(d0 + 2 * D), needByDate: iso(d0 + 9 * D), incoterms: 'FOB', material: 'ERP-WM-8', materialDesc: 'Washing machine 8 kg', quantity: 120, grossWeightKg: 7800, volumeCbm: 42.0 },
    { salesOrder: 'SO-1002', customer: 'AUR', shipFrom: 'BHW', shipTo: 'BLR', readyDate: iso(d0 + 1 * D), needByDate: iso(d0 + 4 * D), incoterms: 'DAP', material: 'ERP-PH-1', materialDesc: 'Pharma cartons', quantity: 900, grossWeightKg: 2700, volumeCbm: 9.0 },
    { salesOrder: 'SO-1003', customer: 'Globex GmbH', shipFrom: 'PNQ', shipTo: 'DEHAM', readyDate: iso(d0 + 3 * D), needByDate: iso(d0 + 24 * D), incoterms: 'CIF', material: 'ERP-TV-55', materialDesc: 'Television 55 in', quantity: 80, grossWeightKg: 1440, volumeCbm: 10.6 },
    { salesOrder: 'SO-1004', customer: 'VEL', shipFrom: 'CHN', shipTo: 'INMAA', readyDate: iso(d0 + 2 * D), needByDate: iso(d0 + 6 * D), incoterms: 'EXW', material: 'ERP-AP-2', materialDesc: 'Auto parts crate', quantity: 0, grossWeightKg: 1500, volumeCbm: 3.2 },
    { salesOrder: 'SO-1005', customer: 'Northwind Apparel', shipFrom: 'BHW', shipTo: 'GGN', readyDate: iso(d0 + 1 * D), needByDate: iso(d0 + 5 * D), incoterms: 'DAP', material: 'ERP-CT-9', materialDesc: 'Apparel cartons', quantity: 1500, grossWeightKg: 4500, volumeCbm: 22.5 },
  ];
}
function erpItems(): Record<string, unknown>[] {
  return [
    { material: 'ERP-TV-55', customer: 'KES', description: 'Television 55 in', goodsType: '', packType: 'carton', lengthM: 1.4, widthM: 0.2, heightM: 0.85, grossKg: 18, unitsPerPack: 1, stackHeight: 3 },
    { material: 'ERP-WM-8', customer: 'KES', description: 'Washing machine 8 kg', goodsType: '', packType: 'carton', lengthM: 0.7, widthM: 0.65, heightM: 0.95, grossKg: 65, unitsPerPack: 1, stackHeight: 2 },
    { material: 'ERP-PH-1', customer: 'AUR', description: 'Pharma cartons', goodsType: 'pharma', packType: '', lengthM: '', widthM: '', heightM: '', grossKg: '', unitsPerPack: '', stackHeight: '' },
    { material: 'ERP-BAD-1', customer: 'VEL', description: 'Size half measured', goodsType: '', packType: 'crate', lengthM: 1.2, widthM: '', heightM: '', grossKg: 40, unitsPerPack: 4, stackHeight: 2 },
  ];
}
export const simulatedErp: ConnectorProvider = {
  id: 'sim-erp',
  kind: 'erp',
  label: 'Simulated ERP',
  simulated: true,
  reads: ['orders', 'items', 'invoices'],
  writes: ['invoices'],
  fields: { orders: ERP_ORDER_FIELDS, items: ERP_ITEM_FIELDS, invoices: ['invoiceNo', 'customer', 'amount', 'currency'] },
  defaultMapping: {
    orders: { ref: 'salesOrder', client: 'customer', origin: 'shipFrom', destination: 'shipTo', readyAt: 'readyDate', requiredAt: 'needByDate', incoterm: 'incoterms', sku: 'material', description: 'materialDesc', qty: 'quantity', weightKg: 'grossWeightKg', volumeCbm: 'volumeCbm' },
    items: { sku: 'material', client: 'customer', description: 'description', category: 'goodsType', pack: 'packType', l: 'lengthM', w: 'widthM', h: 'heightM', grossKg: 'grossKg', unitsPer: 'unitsPerPack', maxStack: 'stackHeight' },
  },
  sample: (read, now) => (read === 'orders' ? erpOrders(now) : read === 'items' ? erpItems() : [{ invoiceNo: 'INV-7001', customer: 'KES', amount: 125000, currency: 'INR' }]),
  fetch: async (read, ctx) => simulatedErp.sample(read, ctx.now),
  push: async (write, _payload, ctx) => ({ ref: `SIM-ERP-${write.toUpperCase()}-${hash(`${ctx.connection.id}:${ctx.now}`).slice(0, 6).toUpperCase()}` }),
};

const TMS_STATUS_FIELDS = ['shipmentRef', 'statusCode', 'statusAt', 'place'];
export const simulatedTms: ConnectorProvider = {
  id: 'sim-tms',
  kind: 'tms',
  label: 'Simulated TMS',
  simulated: true,
  reads: ['shipments', 'statuses'],
  writes: ['bookings', 'milestones', 'pod'],
  fields: { shipments: ['shipmentRef', 'customer', 'origin', 'destination'], statuses: TMS_STATUS_FIELDS },
  defaultMapping: { statuses: { shipmentRef: 'shipmentRef', code: 'statusCode', at: 'statusAt', location: 'place' } },
  sample: (read, now) =>
    read === 'statuses'
      ? [
          { shipmentRef: 'SIM-TMS-UNKNOWN', statusCode: 'PICKED_UP', statusAt: iso(dayStart(now) - D), place: 'BHW' },
          { shipmentRef: 'SIM-TMS-UNKNOWN', statusCode: 'TELEPORTED', statusAt: iso(dayStart(now) - D), place: 'BHW' },
        ]
      : [{ shipmentRef: 'SIM-TMS-1', customer: 'KES', origin: 'BHW', destination: 'GGN' }],
  fetch: async (read, ctx) => simulatedTms.sample(read, ctx.now),
  push: async (write, _payload, ctx) => ({ ref: `SIM-TMS-${write.toUpperCase()}-${hash(`${ctx.connection.id}:${ctx.now}`).slice(0, 6).toUpperCase()}` }),
};

/** The providers the page may offer. Live providers are registered server-side, never here. */
export const SIMULATED_PROVIDERS: ConnectorProvider[] = [simulatedErp, simulatedTms];
export const providerById = (providers: readonly ConnectorProvider[], id: string) => providers.find((p) => p.id === id);
export const newConnection = (provider: ConnectorProvider, existing: ReadonlyMap<string, Connection>): Connection => {
  let id = `conn-${provider.id}`;
  for (let n = 2; existing.has(id); n++) id = `conn-${provider.id}-${n}`;
  return { id, providerId: provider.id, name: provider.label, paused: false, schedule: 'manual', mapping: JSON.parse(JSON.stringify(provider.defaultMapping)) as ConnectorMapping };
};
