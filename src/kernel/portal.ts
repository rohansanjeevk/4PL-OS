// The client portal (#12): what a signed-in client user sees, worked out in the browser from the client-safe
// copy of the event log (`client_events`, made by a database trigger from an allowlist). Nothing here reads
// `docs`, and nothing here writes. The copy holds only live shipment creations, steps, proof-of-delivery uploads,
// a shipment taken out of an import again (`SHIPMENT_WITHDRAWN`, so it leaves the client's page too, #1213),
// the updates a person approved for this client and the client's own quotes (prices only, kernel/portalquote.ts),
// so no cost or margin can reach a client (rule 11) and nothing simulated is shown (rule 8). The figures are the app's own: rows from `buildRows`, values from each measure's
// `calc` in `metrics.ts` (rule 9).
import type { KernelEvent } from './types';
import { CLIENT } from './ref';
import { buildRows, MEASURE, type Cell } from './metrics';
import { trackingView, type TrackRow } from './client';
import { buildFeed, clientBook, toCsv } from './feed';
import { inWorkspace } from './work';
import { tableSheet, type SheetSpec } from './sheets';
import { adaptive, calibrationErrors, type Calibration } from './conformal';
import { project } from './projector';

const D = 864e5;

/** The warehouse's part of the copy (#516), for a client whose goods the team stores: `client_safe_warehouse` in
 *  supabase/migrations/20261224150000_warehouse_portal.sql. */
export const PORTAL_WAREHOUSE_TYPES = ['WMS_CUSTOMER_SET', 'WMS_ASN_SET', 'WMS_RECEIVED', 'WMS_PUTAWAY', 'WMS_PICK_LIST_SET', 'WMS_PICKED', 'WMS_DISPATCHED', 'WMS_SLOT_BOOKED', 'WMS_SLOT_CANCELLED', 'WMS_TRUCK_GATE', 'WMS_BILL_APPROVED', 'WMS_DISPATCH_REQUESTED', 'WMS_DISPATCH_DECLINED'] as const;
/** The event types the client-safe copy holds (supabase/migrations/…_client_portal.sql, …_portal_quotes.sql and …_gainshare_portal.sql, `client_safe`).
 *  `SHIPMENT_WITHDRAWN` is read here already; passing it through `client_safe` is the database part of #1213, still to come. */
export const PORTAL_EVENT_TYPES = ['SHIPMENT_CREATED', 'MILESTONE', 'POD_UPLOADED', 'SHIPMENT_WITHDRAWN', 'CLIENT_NOTICE_APPROVED', 'QUOTE_REQUESTED', 'QUOTE_SENT', 'QUOTE_OUTCOME', 'QUOTE_ANSWERED', 'GAINSHARE_STATEMENT_SHARED', 'CLIENT_REPORT_SHARED', 'REVIEW_PACK_SHARED', 'DEMAND_FORECAST_SHARED', 'DEMAND_CLIENT_PROPOSAL_SET', 'DEMAND_CLIENT_PROPOSAL_DECIDED', ...PORTAL_WAREHOUSE_TYPES] as const;
const PROJECTED = new Set<string>(['SHIPMENT_CREATED', 'MILESTONE', 'POD_UPLOADED', 'SHIPMENT_WITHDRAWN']);

export interface PortalUpdate {
  id: string;
  at: number;
  kind: 'delay' | 'weekly';
  subject: string;
  body: string;
  /** the shipment's reference, for an update about one shipment */
  shipmentRef?: string;
}

export interface PortalView {
  clientId: string;
  clientName: string;
  /** this client's shipments, open ones first, then by how late */
  rows: TrackRow[];
  /** proof of delivery uploaded, by shipment id */
  pod: Set<string>;
  open: number;
  /** the period the figures cover: the last `days` days, by delivery */
  from: number;
  to: number;
  delivered: Cell;
  onTime: Cell;
  delay: Cell;
  /** an estimate (rule 10): never added to a measured figure */
  co2: Cell;
  /** on a carrier figure or an entered GLEC default; no value when there is none */
  co2Measured: Cell;
  updates: PortalUpdate[];
  /** when the newest event in the copy was recorded; 0 with none */
  latestAt: number;
}

/** Only live events of this client's copy, whatever the caller passes. */
export function portalEvents(events: KernelEvent[]): KernelEvent[] {
  return events.filter((e) => inWorkspace(e, 'live') && (PORTAL_EVENT_TYPES as readonly string[]).includes(e.type));
}

export function portalView(events: KernelEvent[], clientId: string, now: number, days = 90): PortalView {
  const evs = portalEvents(events);
  const book = clientBook(
    evs.filter((e) => PROJECTED.has(e.type)),
    clientId,
    now,
  );
  const to = now + 1;
  const from = now - days * D;
  const rows = buildRows({ from, to, client: clientId }, book.shipments.values(), [], book.contractFor, book.orders, book.loads);
  const view = trackingView(book.shipments.values(), clientId);
  const pod = new Set([...book.shipments.values()].filter((s) => s.legs.some((l) => l.milestones.some((m) => m.code === 'DELIVERED' && m.pod))).map((s) => s.id));
  const updates: PortalUpdate[] = [];
  for (const e of evs) {
    if (e.type !== 'CLIENT_NOTICE_APPROVED' || e.clientId !== clientId) continue;
    const s = book.shipments.get(e.shipmentId);
    updates.push({ id: e.id, at: e.recordedAt, kind: e.kind, subject: e.subject, body: e.body, ...(s ? { shipmentRef: s.plan.ref } : {}) });
  }
  updates.sort((a, b) => b.at - a.at);
  return {
    clientId,
    clientName: CLIENT[clientId]?.name ?? clientId,
    rows: view,
    pod,
    open: view.filter((r) => !r.delivered).length,
    from,
    to,
    delivered: MEASURE.shipments.calc(rows),
    onTime: MEASURE.onTime.calc(rows),
    delay: MEASURE.delay.calc(rows),
    co2: MEASURE.co2.calc(rows),
    co2Measured: MEASURE.co2Measured.calc(rows),
    updates,
    latestAt: evs.reduce((a, e) => Math.max(a, e.recordedAt), 0),
  };
}

/** The shipments table of this client's feed, as a CSV file: the same columns the analytics feed (#37) serves a client. */
export function portalCsv(events: KernelEvent[], clientId: string, now: number, days = 90): string {
  return toCsv(portalShipments(events, clientId, now, days));
}
function portalShipments(events: KernelEvent[], clientId: string, now: number, days: number) {
  const evs = portalEvents(events).filter((e) => PROJECTED.has(e.type));
  const feed = buildFeed(clientBook(evs, clientId, now), { from: now - days * D, to: now + 1, now, scope: { kind: 'client', clientId } });
  return feed.tables.shipments!;
}
/** The same table as a workbook for the client (#317): live shipments only, and no money columns (rule 11). */
export function portalSheet(events: KernelEvent[], clientId: string, now: number, days = 90): SheetSpec {
  return tableSheet(portalShipments(events, clientId, now, days), { title: 'Shipments', note: `${CLIENT[clientId]?.name ?? clientId}: shipments of the last ${days} days.`, audience: 'client', simulated: false });
}

/** A rate or median with its range, in plain words (rule 9: a rate is shown with its range). */
export function withRange(id: 'onTime' | 'delay', c: Cell): string {
  const m = MEASURE[id];
  if (c.value == null) return 'none yet';
  const v = m.format(c.value);
  if (c.lo == null || c.hi == null || !Number.isFinite(c.lo) || !Number.isFinite(c.hi)) return v;
  return `${v} (likely ${m.format(c.lo)} to ${m.format(c.hi)})`;
}

/** The arrival-range calibration from this client's own delivered shipments (kernel/conformal.ts), for the bands a
 *  tracking link keeps (#382). A client cannot read the team's other deliveries, so its ranges come from its own. */
export function portalCalibration(events: KernelEvent[], clientId: string, now: number): Calibration {
  const book = clientBook(portalEvents(events).filter((e) => PROJECTED.has(e.type)), clientId, now);
  const delivered = [...book.shipments.values()].filter((s) => s.actualDelivery != null);
  return adaptive(calibrationErrors(delivered, (evs, asOf) => [...project(evs, now, asOf).values()][0])).cal;
}
