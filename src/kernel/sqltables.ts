// The tables the analyst workbench reads (#209): flat, read-only copies of the main projections and the event
// log, built from the same figures the screens use (metrics.ts rows for delivered shipments). Columns marked
// internal (cost, revenue, margin, invoice amounts) are left out for a viewer, so a viewer's query cannot name
// them. Estimated columns say so. Saved queries and pins are events.
import { SHIPPER_HIDDEN, type TeamKind } from './teamkind';
import type { ExceptionState, KernelEvent, ShipmentState } from './types';
import type { InvoiceState } from './audit';
import type { Row } from './metrics';
import type { Result, Table } from './sqlmini';
import type { ViewSpec } from './evolution';
import { conv } from './audit';
import type { Ccy } from './orders';
import type { FamilyId } from './eventfamily';

export interface ColumnInfo {
  name: string;
  about: string;
  internal?: true;
  estimate?: true;
}
export interface TableInfo {
  name: string;
  about: string;
  columns: ColumnInfo[];
}
const C = (name: string, about: string, x: Partial<ColumnInfo> = {}): ColumnInfo => ({ name, about, ...x });
export const TABLES: TableInfo[] = [
  {
    name: 'shipments',
    about: 'One row per shipment. Delivery figures are filled in once it is delivered.',
    columns: [
      C('id', 'Shipment id'),
      C('ref', 'Shipment reference'),
      C('client', 'Client id'),
      C('origin', 'Origin location id'),
      C('destination', 'Destination location id'),
      C('mode', 'Main mode: ocean, air, road, rail or warehouse'),
      C('carrier', 'Main carrier id'),
      C('status', 'Current status'),
      C('created_at', 'Created, ms since 1970'),
      C('planned_delivery', 'Planned delivery, ms since 1970'),
      C('predicted_delivery', 'Predicted delivery, ms since 1970'),
      C('delivered_at', 'Delivered, ms since 1970; null until delivered'),
      C('on_time', 'Delivered within its allowance: true or false; null until delivered'),
      C('delay_h', 'Hours delivered after plan (negative = early)'),
      C('kg', 'Weight in kg'),
      C('exceptions', 'Exceptions raised on it'),
      C('co2_kg', 'Estimated emissions in kg CO2e, from distance, weight and mode factors, with hub handling', { estimate: true }),
      C('co2_measured_kg', 'Emissions in kg CO2e on a carrier figure or an entered GLEC default; never add it to co2_kg'),
      C('cost_inr', 'Contract cost of its legs, INR', { internal: true }),
      C('revenue_inr', 'What the client is charged, INR', { internal: true }),
      C('margin_inr', 'Revenue minus cost, INR', { internal: true }),
    ],
  },
  {
    name: 'legs',
    about: 'One row per leg of each shipment.',
    columns: [C('shipment_id', 'Shipment id'), C('ref', 'Shipment reference'), C('seq', 'Leg number'), C('mode', 'Mode'), C('carrier', 'Carrier id'), C('from_loc', 'From location id'), C('to_loc', 'To location id'), C('status', 'planned, active or done'), C('planned_start', 'First planned step, ms'), C('planned_end', 'Last planned step, ms'), C('actual_start', 'First step reported, ms'), C('actual_end', 'Last step reported, ms')],
  },
  {
    name: 'exceptions',
    about: 'One row per exception.',
    columns: [C('id', 'Exception id'), C('shipment_id', 'Shipment id'), C('rule', 'The rule that raised it'), C('title', 'Title'), C('severity', 'Severity'), C('state', 'open, acknowledged, resolved or cleared'), C('opened_at', 'Opened, ms'), C('acked_at', 'Acknowledged, ms'), C('resolved_at', 'Resolved, ms'), C('assignee', 'Assigned to')],
  },
  {
    name: 'invoices',
    about: 'One row per carrier invoice received.',
    columns: [C('id', 'Invoice id'), C('carrier', 'Carrier id'), C('number', 'Invoice number'), C('date', 'Invoice date, ms'), C('ccy', 'Currency'), C('status', 'Clean, Review, Disputed, Approved or Exported'), C('lines', 'Number of lines'), C('total', 'Billed total in its currency', { internal: true }), C('total_inr', 'Billed total, INR', { internal: true }), C('approved_inr', 'Approved amount, INR', { internal: true }), C('overbilled_inr', 'Billed above the contract on flagged lines, INR', { internal: true })],
  },
  {
    name: 'events',
    about: 'The event log, without payloads: what happened, to what, when and by whom.',
    columns: [C('id', 'Event id'), C('type', 'Event type'), C('shipment_id', 'Shipment, or an area such as _audit'), C('aggregate_id', 'What it belongs to'), C('occurred_at', 'When it happened, ms'), C('recorded_at', 'When it was recorded, ms'), C('source', 'Where it came from'), C('actor', 'Who or what wrote it')],
  },
];

/** The tables a role may read: a viewer gets no internal columns, and a shipper team (#494) no revenue or margin. */
export function visibleTables(role: string, kind: TeamKind = '4pl'): TableInfo[] {
  const hidden = kind === 'shipper' ? SHIPPER_HIDDEN.columns : [];
  return TABLES.map((t) => ({ ...t, columns: t.columns.filter((c) => (role !== 'viewer' || !c.internal) && !hidden.includes(c.name)) }));
}

export interface Sources {
  ships: Map<string, ShipmentState>;
  rows: Row[]; // metrics rows for delivered shipments, over all time
  exceptions: ExceptionState[];
  invoices: InvoiceState[];
  events: KernelEvent[];
}
const pick = (o: Record<string, unknown>, cols: ColumnInfo[]) => Object.fromEntries(cols.map((c) => [c.name, (o[c.name] ?? null) as never]));
/** Build the tables for a role. Only the columns the role may see are put in the rows at all. */
export function buildTables(src: Sources, role: string, kind: TeamKind = '4pl'): Record<string, { rows: Table; columns: string[] }> {
  const vis = new Map(visibleTables(role, kind).map((t) => [t.name, t.columns]));
  const byId = new Map(src.rows.map((r) => [r.id, r]));
  const excCount = new Map<string, number>();
  for (const e of src.exceptions) excCount.set(e.shipmentId, (excCount.get(e.shipmentId) ?? 0) + 1);
  const main = (s: ShipmentState) => s.plan.legs.find((l) => l.mode === 'ocean' || l.mode === 'air') ?? s.plan.legs[0];
  const shipments = [...src.ships.values()].map((s) => {
    const r = byId.get(s.id);
    return pick(
      {
        id: s.id,
        ref: s.plan.ref,
        client: s.plan.clientId,
        origin: s.plan.origin,
        destination: s.plan.destination,
        mode: r?.mode ?? main(s)?.mode,
        carrier: r?.carrier ?? main(s)?.partyId,
        status: s.status,
        created_at: s.createdAt,
        planned_delivery: s.plannedEta,
        predicted_delivery: s.predictedEta,
        delivered_at: s.actualDelivery,
        on_time: r ? r.onTime : null,
        delay_h: r ? Math.round(r.delayH * 10) / 10 : null,
        kg: s.plan.weightKg,
        exceptions: excCount.get(s.id) ?? 0,
        co2_kg: r ? Math.round(r.co2Kg * 10) / 10 : null,
        co2_measured_kg: r ? Math.round((r.co2MeasuredKg ?? 0) * 10) / 10 : null,
        cost_inr: r?.costInr ?? null,
        revenue_inr: r?.revenueInr ?? null,
        margin_inr: r && r.revenueInr != null && r.costInr != null ? r.revenueInr - r.costInr + (r.recoveredInr ?? 0) : null,
      },
      vis.get('shipments')!,
    );
  });
  const legs = [...src.ships.values()].flatMap((s) =>
    s.legs.map((l) => {
      const ms = l.milestones;
      return pick({ shipment_id: s.id, ref: s.plan.ref, seq: l.seq, mode: l.mode, carrier: l.partyId, from_loc: l.from, to_loc: l.to, status: l.status, planned_start: ms[0]?.plannedAt, planned_end: ms[ms.length - 1]?.plannedAt, actual_start: ms[0]?.act, actual_end: ms[ms.length - 1]?.act }, vis.get('legs')!);
    }),
  );
  const exceptions = src.exceptions.map((e) => pick({ id: e.id, shipment_id: e.shipmentId, rule: e.rule, title: e.title, severity: e.severity, state: e.state, opened_at: e.openedAt, acked_at: e.ackedAt, resolved_at: e.resolvedAt, assignee: e.assignee }, vis.get('exceptions')!));
  const invoices = src.invoices.map((i) =>
    pick(
      { id: i.id, carrier: i.partyId, number: i.number, date: i.date, ccy: i.ccy, status: i.status, lines: i.lines.length, total: i.total, total_inr: Math.round(conv(i.total, i.ccy as Ccy, 'INR')), approved_inr: i.approvedAmount != null ? Math.round(conv(i.approvedAmount, i.ccy as Ccy, 'INR')) : null, overbilled_inr: Math.round(i.overbilledInr) },
      vis.get('invoices')!,
    ),
  );
  const events = src.events.map((e) => pick({ id: e.id, type: e.type, shipment_id: e.shipmentId, aggregate_id: e.aggregateId, occurred_at: e.occurredAt, recorded_at: e.recordedAt, source: e.source, actor: e.actor }, vis.get('events')!));
  const t = (name: string, rows: Table) => ({ rows, columns: vis.get(name)!.map((c) => c.name) });
  return { shipments: t('shipments', shipments), legs: t('legs', legs), exceptions: t('exceptions', exceptions), invoices: t('invoices', invoices), events: t('events', events) };
}

// ---------- saved queries ----------
export interface SavedQuery {
  ref: string;
  name: string;
  sql: string;
  shared: boolean;
  owner: string;
  at: number;
}
export type QueryEvent = { type: 'SQL_QUERY_SAVED'; ref: string; name: string; sql: string; shared: boolean } | { type: 'SQL_QUERY_REMOVED'; ref: string };

/** Security-pack family of each QueryEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const QUERY_EVENT_FAMILY: Record<QueryEvent['type'], FamilyId> = {
  SQL_QUERY_SAVED: 'workspace',
  SQL_QUERY_REMOVED: 'workspace',
};

/** Saved queries: a person's own, and those others shared. Only the owner can change or remove one. */
export function projectQueries(events: KernelEvent[], me: string): SavedQuery[] {
  const m = new Map<string, SavedQuery>();
  for (const e0 of events) {
    const e = e0 as KernelEvent & Partial<{ ref: string; name: string; sql: string; shared: boolean }>;
    if (e.type === 'SQL_QUERY_SAVED' && e.ref && typeof e.sql === 'string' && e.sql.trim()) {
      const prev = m.get(e.ref);
      if (prev && prev.owner !== e.actor) continue;
      m.set(e.ref, { ref: e.ref, name: String(e.name ?? '').slice(0, 90) || 'Untitled query', sql: e.sql.slice(0, 4000), shared: !!e.shared, owner: e.actor, at: e.recordedAt });
    } else if (e.type === 'SQL_QUERY_REMOVED' && e.ref && m.get(e.ref)?.owner === e.actor) m.delete(e.ref);
  }
  return [...m.values()].filter((q) => q.owner === me || q.shared).sort((a, b) => b.at - a.at);
}

// ---------- results as a view: a table, or a chart where the shape allows one ----------
export type ChartKind = 'bar' | 'line' | null;
/** A bar chart for a label and a number (up to 40 rows); a line for dates or months and a number; otherwise none. */
export function chartFor(r: Result): ChartKind {
  if (r.columns.length < 2 || !r.rows.length || r.rows.length > 400) return null;
  if (!r.rows.every((x) => typeof x[1] === 'number' || x[1] == null)) return null;
  if (r.rows.every((x) => typeof x[0] === 'string' && /^\d{4}-\d{2}(-\d{2})?$/.test(x[0]))) return 'line';
  if (r.rows.length <= 40 && r.rows.every((x) => typeof x[0] === 'string' || typeof x[0] === 'boolean' || x[0] == null)) return 'bar';
  return null;
}
const cell = (v: unknown) => (v == null ? '' : typeof v === 'number' ? Math.round(v * 1000) / 1000 : String(v));
export function resultView(r: Result, title: string): ViewSpec {
  const c = chartFor(r);
  if (c === 'bar') return { kind: 'bar', title, bars: r.rows.map((x) => ({ label: x[0] == null ? '(none)' : String(x[0]), value: Number(x[1] ?? 0) })), unit: r.columns[1] };
  if (c === 'line') return { kind: 'line', title, points: [...r.rows].sort((a, b) => String(a[0]).localeCompare(String(b[0]))).map((x) => ({ x: String(x[0]), y: Number(x[1] ?? 0) })), unit: r.columns[1] };
  return { kind: 'table', title, columns: r.columns, rows: r.rows.slice(0, 50).map((x) => x.map(cell)), note: r.rows.length > 50 ? `First 50 of ${r.rows.length} rows` : undefined };
}
